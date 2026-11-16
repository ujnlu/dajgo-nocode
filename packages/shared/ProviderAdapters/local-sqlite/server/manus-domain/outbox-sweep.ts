// 把两半接起来:该发的算出来,然后发。
//
// `reminders.ts` 说现在哪些记录到点了,`integrations.ts` 负责发和重试。这个文件是它们之间
// 的那根线,以及那根线什么时候被拉一下。
//
// 直接读 `manus_records` 而不是走 `domainRepository.list`:后者要一个 actor,而一个定时器
// 没有身份。提醒不是「某个角色能看见什么」的问题 —— 到期就是到期,谁被通知由契约里的
// integration 说了算,不由这个 sweep 假冒一个管理员来决定。
import { domainDatabase } from './database';
import { enqueueOutbox, deliverDueOutbox, type IntegrationDeclaration } from './integrations';
import { domainPlan } from './plan';
import { dueReminders, fillTemplate, remindersOf, type ReminderDeclaration } from './reminders';
import { completedThisPeriod } from '../../shared/recurrence';

function integrations(): IntegrationDeclaration[] {
  return (domainPlan as { integrations?: IntegrationDeclaration[] }).integrations ?? [];
}

function recordsOf(entity: string): Record<string, unknown>[] {
  return (domainDatabase
    .prepare('SELECT id, data, owner_id FROM manus_records WHERE entity = ?')
    .all(entity) as { id: string; data: string; owner_id: string }[])
    .map(row => {
      try {
        return { ...(JSON.parse(row.data) as Record<string, unknown>), id: row.id, _ownerId: row.owner_id };
      } catch {
        return { id: row.id, _ownerId: row.owner_id };
      }
    });
}

// 模板里的洞填的是**人读的值**,不是外键。
//
// `{{case}}` 在一条待办上存的是它所属案件的 id —— 一串 uuid 印进「待办到期:提交起诉状(3f9a…)」。
// 验收逐条问的是「通知包含关联的案件名称」,而作者按 payload 帮助写下 `{{case}}` 就该拿到名称。
// 所以发之前把关系列换成目标记录的 `primaryField`;目标找不到(已删)就留原值,不留空。
function presentable(entityName: string, record: Record<string, unknown>): Record<string, unknown> {
  const entity = domainPlan.entities.find(candidate => candidate.name === entityName);
  if (!entity) return record;
  const out: Record<string, unknown> = { ...record };
  for (const field of entity.fields) {
    if (field.sourceType !== 'relation' || typeof field.relation !== 'string') continue;
    const target = domainPlan.entities.find(candidate => candidate.name === field.relation);
    const value = record[field.name];
    if (!target || value === null || value === undefined || value === '') continue;
    const related = recordsOf(target.name).find(row => String(row.id) === String(value));
    const label = related?.[target.primaryField];
    if (typeof label === 'string' && label.trim()) out[field.name] = label;
  }
  return out;
}

/** 契约里每一条提醒,现在该进队列的都进队列。返回真正新入队的条数(去重后)。 */
export function enqueueDueReminders(now = Date.now()): number {
  const declared = remindersOf(domainPlan);
  if (declared.length === 0) return 0;
  const wired = integrations();
  let queued = 0;
  for (const original of declared) {
    const setting = original.window?.settingsEntity ? recordsOf(original.window.settingsEntity)[0] : undefined;
    const reminder = setting ? { ...original, window: { ...original.window,
      days: Number(setting[original.window?.settingsDaysField ?? ''] ?? Math.abs(original.offsetDays)),
      timezone: String(setting[original.window?.timezoneField ?? ''] ?? 'UTC'),
    } } : original;
    for (const due of dueReminders(reminder, recordsOf(reminder.entity), now)) {
      const id = enqueueOutbox(wired, {
        integration: reminder.integration,
        title: fillTemplate(reminder.title, presentable(reminder.entity, due.record)),
        body: fillTemplate(reminder.body ?? '', presentable(reminder.entity, due.record)),
        payload: {
          reminderId: reminder.id,
          entity: reminder.entity,
          recordId: String(due.record.id),
          dueAt: due.dueAt,
          ...(reminder.recipientRoles ? { recipientRoles: reminder.recipientRoles } : {}),
          ...(reminder.recipientOwner ? { recipientIds: typeof due.record._ownerId === 'string' ? [due.record._ownerId] : [] } : {}),
        },
        dedupeKey: due.dedupeKey,
      }, now);
      if (id) queued += 1;
    }
  }
  return queued;
}

/** 一趟:算出该发的,再把到期的(含重试到期的)发一遍。 */
let sweeping: Promise<{ queued: number; attempted: number; sent: number; retrying: number; failed: number }> | null = null;
export function sweepOutbox(now = Date.now()) {
  // Timer, manual run and external scheduler share one in-flight delivery operation.
  if (sweeping) return sweeping;
  resetPeriodicCompletions(now);
  const queued = enqueueDueReminders(now);
  sweeping = deliverDueOutbox(integrations(), now).then(delivered => ({ queued, ...delivered })).finally(() => { sweeping = null; });
  return sweeping;
}

// 写入之后马上扫一趟,不等下一个 60 秒。
//
// 「创建一个待办,日期设为今天,保存后检查通知区域」—— 验收就是这么验的,而 60 秒的 interval
// 让这次保存和它的通知之间隔着最多一分钟,读的人在这一分钟里看到的是「没有通知」。只对声明了
// reminders 的实体拉线;250ms 内的连续写入合并成一趟;失败只 warn,不影响那次写入本身。
// 测试里不起,理由同 `startOutboxSweep`。
let soon: ReturnType<typeof setTimeout> | null = null;
export function sweepSoonFor(entityName: string) {
  if (process.env.VITEST || process.env.NODE_ENV === 'test') return;
  if (!remindersOf(domainPlan).some(reminder => reminder.entity === entityName)) return;
  if (soon) return;
  soon = setTimeout(() => {
    soon = null;
    void sweepOutbox().catch(error => {
      console.warn('[outbox] sweep after write failed', error instanceof Error ? error.message : error);
    });
  }, 250);
  soon.unref?.();
}

export function resetPeriodicCompletions(now = Date.now()) {
  for (const reminder of remindersOf(domainPlan)) {
    if (!reminder.completion) continue;
    const setting = reminder.window?.settingsEntity ? recordsOf(reminder.window.settingsEntity)[0] : undefined;
    const timezone = String(setting?.[reminder.window?.timezoneField ?? ''] ?? reminder.window?.timezone ?? 'UTC');
    for (const record of recordsOf(reminder.entity)) {
      const value = record[reminder.completion.field];
      if (!value || completedThisPeriod(value, now, timezone)) continue;
      const { id, ...data } = record;
      data[reminder.completion.field] = null;
      domainDatabase.prepare('UPDATE manus_records SET data = ?, version = version + 1, updated_at = ? WHERE entity = ? AND id = ?').run(JSON.stringify(data), now, reminder.entity, id);
    }
  }
}

/** Called inside the transaction that creates an expense; a rollback also removes its alert. */
export function enqueueThresholdReminders(entity: string, record: { id: string; [field: string]: unknown }, now = Date.now()) {
  for (const reminder of remindersOf(domainPlan)) {
    const rule = reminder.threshold;
    if (!rule || rule.entity !== entity) continue;
    if (rule.kindField && String(record[rule.kindField]) !== rule.expenseValue) continue;
    const target = domainPlan.entities.find(e => e.name === reminder.entity);
    if (!target) continue;
    const relation = String(record[rule.via] ?? '');
    const parent = recordsOf(reminder.entity).find(row => String(row.id) === relation || String(row[target.primaryField]) === relation);
    if (!parent) continue;
    const refs = new Set([String(parent.id), String(parent[target.primaryField])]);
    const actual = recordsOf(entity).filter(row => refs.has(String(row[rule.via])) && (!rule.kindField || String(row[rule.kindField]) === rule.expenseValue)).reduce((sum, row) => sum + Number(row[rule.amountField] ?? 0), 0);
    const expected = Number(parent[rule.expectedField] ?? 0);
    const setting = rule.settingsEntity ? recordsOf(rule.settingsEntity)[0] : undefined;
    const threshold = Number(setting?.[rule.valueField ?? ''] ?? 0);
    const limit = setting?.[rule.modeField ?? ''] === rule.percentValue ? expected * (1 + threshold / 100) : expected + threshold;
    if (!Number.isFinite(actual) || !Number.isFinite(limit) || actual <= limit) continue;
    const values = { ...parent, actual, expected };
    enqueueOutbox(integrations(), { integration: reminder.integration, title: fillTemplate(rule.title, values), body: fillTemplate(rule.body, values), payload: { entity: reminder.entity, recordId: String(parent.id), transactionId: record.id, type: 'threshold', actual, expected }, dedupeKey: `threshold:${reminder.id}:${record.id}` }, now);
  }
}

// 拉这根线的那只手。
//
// 一个进程内的 interval,不是平台的 heartbeat:`_core/heartbeat.ts` 要 `BUILT_IN_FORGE_API_URL`,
// 而一份在验收机器上 `npm start` 起来的产品没有它 —— 只挂在平台调度上的提醒,恰恰在被评审的
// 那台机器上一次都不会响。
//
// 60 秒。提醒的粒度是日历日,所以这个数字只决定「当天多久之内响」,不决定发几条;真正管
// 「一天只发一条」的是 `dedupeKey`。
const SWEEP_MS = 60_000;
let timer: ReturnType<typeof setInterval> | null = null;

export function startOutboxSweep() {
  // 测试里不起:一个跑在后台的 interval 会让每个测试文件多挂 60 秒才退出,而它做的事
  // 每一件都有自己的直接调用可以测。
  if (timer || process.env.VITEST || process.env.NODE_ENV === 'test') return null;
  if (process.env.MANUS_OUTBOX_SWEEP === '0') return null;
  resetPeriodicCompletions();
  timer = setInterval(() => {
    // 一趟扫挂了不能把进程带走。错误落在发件箱行的 `last_error` 里,这里只保证下一趟还在。
    void sweepOutbox().catch(error => {
      console.warn('[outbox] sweep failed', error instanceof Error ? error.message : error);
    });
  }, SWEEP_MS);
  // 让它不要拖住进程退出 —— 一个 60 秒的 interval 会让 `npm start` 的 Ctrl-C 慢一分钟。
  timer.unref?.();
  return timer;
}

export function stopOutboxSweep() {
  if (timer) clearInterval(timer);
  timer = null;
}
