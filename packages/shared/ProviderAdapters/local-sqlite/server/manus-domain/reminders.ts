// 到期提醒:没有人点的那一半。
//
// 一条命令发出去的通知有人按了按钮;「合同还有 7 天到期」没有。评审要的两件事里,这是产品
// 里从来不存在的那件 —— 契约有日期列、有负责人、有状态,却没有任何一句话能说「这一列到期
// 之前提醒谁」,于是没有任何东西被编译,也就没有任何东西会响。
//
// 判定是纯的,存储不在这里:一个 sweep 什么时候该发什么,要能被单测直接执行,而 `Date.now()`
// 和一张表会让它变成一个要摆场景的集成测试。这个文件回答「现在这批记录里,哪些该发」,
// `integrations.ts` 负责发和重试。

import type { DomainPlan } from './types';
import { occurrences, dayKey, addDays, type RecurrenceRule } from '../../shared/recurrence';

export type ReminderDeclaration = {
  id: string;
  entity: string;
  /** 被盯着的那一列。日期或日期时间。 */
  dateField: string;
  /**
   * 相对到期日多少天。负数是提前(到期前 7 天 → `-7`),0 是当天,正数是逾期之后。
   *
   * 有符号而不是「提前几天」,因为逾期提醒是同一个机制的另一侧:一份合同过期三天没人归档,
   * 要发的是同一条链路上的同一种消息。
   */
  offsetDays: number;
  /** Opt-in recurrence and window semantics; omitted declarations retain exact-day behavior. */
  recurrence?: { frequencyField: string; rules: Record<string, RecurrenceRule> };
  window?: { daysField?: string; days?: number; timezone?: string; settingsEntity?: string; settingsDaysField?: string; timezoneField?: string };
  completion?: { field: string; period: 'month'; setAction?: string; clearAction?: string };
  threshold?: { entity: string; via: string; amountField: string; expectedField: string; kindField?: string; expenseValue?: string; settingsEntity?: string; modeField?: string; valueField?: string; percentValue?: string; title: string; body: string };

  recipientRoles?: string[];
  recipientOwner?: boolean;
  integration: string;
  title: string;
  body?: string;
  /** 这些状态的记录不提醒 —— 已归档的合同不需要有人再看一眼。 */
  unless?: { field: string; values: string[] };
};

/** 契约里声明的提醒。缺席就是空表,而不是抛 —— 大多数产品一条都没有。 */
export function remindersOf(plan: DomainPlan): ReminderDeclaration[] {
  const declared = (plan as { reminders?: unknown }).reminders;
  if (!Array.isArray(declared)) return [];
  return declared.filter((item): item is ReminderDeclaration => Boolean(item)
    && typeof (item as ReminderDeclaration).id === 'string'
    && typeof (item as ReminderDeclaration).entity === 'string'
    && typeof (item as ReminderDeclaration).dateField === 'string'
    && typeof (item as ReminderDeclaration).integration === 'string');
}

// 一天的边界,按本地时区。
//
// 「到期前 7 天」说的是日历上的 7 天,不是 604800000 毫秒:一条 23:50 到期的合同和一条
// 次日 00:10 到期的合同差 20 分钟,却差一整个日历日,而提醒是人按日历读的。两边都归到当天
// 零点再比,这个差别就不会变成「有时早发一天」这种没人复现得了的抖动。
function startOfDay(at: number): number {
  const date = new Date(at);
  date.setHours(0, 0, 0, 0);
  return date.getTime();
}

/** 这条记录的日期列读出来的时刻。读不出来就是 null —— 空的、乱写的、别的类型的都算。 */
export function dueAtOf(record: Record<string, unknown>, field: string): number | null {
  const raw = record[field];
  if (typeof raw === 'number' && Number.isFinite(raw)) return raw;
  if (typeof raw !== 'string' || raw.trim() === '') return null;
  const parsed = Date.parse(raw);
  return Number.isNaN(parsed) ? null : parsed;
}

/**
 * 现在这一批记录里,这条提醒该为哪些发。
 *
 * 「该发」的判据是**日历日相等**,不是「已经过了那个点」:后者会让一条到期日在三个月前的
 * 旧记录在系统上线当天集体炸出来,而那不是提醒,是刷屏。到点当天发一次,`dedupeKey` 保证
 * 一天里扫多少次都只有一条。
 */
export function dueReminders(
  reminder: ReminderDeclaration,
  records: readonly Record<string, unknown>[],
  now = Date.now(),
): Array<{ record: Record<string, unknown>; dueAt: number; dedupeKey: string }> {
  const today = startOfDay(now);
  const localTimezone = Intl.DateTimeFormat().resolvedOptions().timeZone;
  const todayKey = dayKey(now, localTimezone);
  if (reminder.window || reminder.recurrence) {
    const timezone = reminder.window?.timezone ?? 'UTC';
    const from = dayKey(now, timezone)!;
    return records.flatMap(record => {
      if (reminder.unless?.values.includes(String(record[reminder.unless.field] ?? ''))) return [];
      const rawDays = reminder.window?.daysField ? record[reminder.window.daysField] : undefined;
      const days = Number(rawDays ?? reminder.window?.days ?? Math.abs(reminder.offsetDays));
      if (!Number.isFinite(days) || days < 0 || days > 3660) return [];
      return occurrences(record, { dateField: reminder.dateField, ...reminder.recurrence }, from, addDays(from, Math.floor(days)))
        .filter(() => Boolean(record.id))
        .map(date => ({ record: { ...record, [reminder.dateField]: date }, dueAt: Date.parse(date + 'T00:00:00Z'), dedupeKey: `reminder:${reminder.id}:${record.id}:${date}` }));
    });
  }
  const out: Array<{ record: Record<string, unknown>; dueAt: number; dedupeKey: string }> = [];
  for (const record of records) {
    if (reminder.unless) {
      const value = String(record[reminder.unless.field] ?? '');
      if (reminder.unless.values.includes(value)) continue;
    }
    const dueAt = dueAtOf(record, reminder.dateField);
    if (dueAt === null) continue;
    // Date-only values are calendar dates, while timestamps use the server timezone.
    // Calendar arithmetic avoids shifting reminders across daylight-saving changes.
    const dueKey = dayKey(record[reminder.dateField], localTimezone);
    if (!dueKey || addDays(dueKey, reminder.offsetDays) !== todayKey) continue;
    const id = String((record as { id?: unknown }).id ?? '');
    if (!id) continue;
    // 日历日进 key:同一条记录在同一天只发一条,而它明年同一天到期时还发得出来。
    out.push({ record, dueAt, dedupeKey: `reminder:${reminder.id}:${id}:${today}` });
  }
  return out;
}

/**
 * 消息正文里的洞。
 *
 * 只认 `{{field}}` 一种写法,值直接取自记录 —— 提醒不是模板引擎,而一个能求值的模板是一条
 * 从契约通到服务端的路。读不出来的洞留成空串而不是打印 `undefined`。
 */
export function fillTemplate(template: string, record: Record<string, unknown>): string {
  return template.replace(/\{\{\s*([A-Za-z_][\w.]*)\s*\}\}/gu, (_match, name: string) => {
    const value = record[name];
    return value === null || value === undefined ? '' : String(value);
  });
}
