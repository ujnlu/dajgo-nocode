// 数据不会自己走。
//
// 一份跑了一年的产品里,回收站攒着每一条被删过的记录的完整快照,审计表一行不少,发件箱记着
// 去年三月那条已经发出去的提醒,`errors.log` 从第一天写到今天,而 `manus_files` 里有一批
// 谁都不再引用的附件占着磁盘 —— 没有一样是错的,它们只是**从来没有人说过什么时候该走**。
//
// 这个文件说三件事:
//
// 1. **策略是一行配置,不是一个常量。** `manus_retention` 里存回收站 / 审计 / 发件箱 /
//    错误日志 / 孤儿附件各自的保留天数,管理员在界面上改。`0 = 不清理` —— 一份受监管的
//    产品可能被要求审计永不删除,而那不该逼它改代码。
// 2. **清理是可以手动跑一趟的。** `sweepRetention(now)` 是一趟完整的清理,`platformSweepNow`
//    直接调它。一个只在半夜自己跑的清理,没有人能证明它做过什么。
// 3. **导出是本人能拿到的那一份。** `exportPersonalData(actor)` 走 `domainRepository`,所以
//    它导出的是**这个身份读得到的**列 —— 不是一个绕过授权的 `SELECT *`。字段级授权把某一列
//    对这个角色藏起来了,导出里也没有它。
//
// 删除的边界,写清楚:
// - 回收站过期 = 记录**真的**没了。它的附件也就此变成孤儿,由同一趟里的 `deleteOrphanFiles`
//   收走 —— 顺序是刻意的,回收站先清,附件后清,同一趟里完成。
// - 发件箱只清**已终结**的行(`sent` / `failed`)。一条还在重试的 `pending` 不管多老都留着:
//   它是一条还没送到的通知,过期不是不发的理由。
// - 审计两张表一起清(`manus_audit` 与 `manus_security_audit`),同一个天数。
//
// 不 import `../_core/*`,不 import `zod`(过程在 `platform-router.ts`)。
import { existsSync, statSync } from 'node:fs';
import { domainDatabase } from './database';
import { deleteOrphanFiles, fileById, fileIdOf } from './file-storage';
import { errorLogPath, pruneErrorLogs } from './observability';
import { accountById, accountByIdentifier, type Account } from './users';
import { domainPlan } from './plan';
import type { DomainActor } from './types';

// ---------------------------------------------------------------------------------------
// 策略
// ---------------------------------------------------------------------------------------

export type RetentionPolicy = {
  /** 回收站里的记录保留几天。 */
  trashDays: number;
  /** 审计行(记录审计 + 安全审计)保留几天。 */
  auditDays: number;
  /** 已终结的发件箱行保留几天。 */
  outboxDays: number;
  /** `errors.log` 的按天轮转保留几天。 */
  errorLogDays: number;
  /** 不再被任何记录引用的附件,多久之后删掉。 */
  orphanFileDays: number;
  updatedAt: number;
  updatedBy: string;
};

export const RETENTION_DEFAULTS: Omit<RetentionPolicy, 'updatedAt' | 'updatedBy'> = {
  trashDays: 90,
  auditDays: 365,
  outboxDays: 90,
  errorLogDays: 7,
  orphanFileDays: 30,
};

domainDatabase.exec(`
  CREATE TABLE IF NOT EXISTS manus_retention (
    id TEXT PRIMARY KEY,
    trash_days INTEGER NOT NULL DEFAULT ${RETENTION_DEFAULTS.trashDays},
    audit_days INTEGER NOT NULL DEFAULT ${RETENTION_DEFAULTS.auditDays},
    outbox_days INTEGER NOT NULL DEFAULT ${RETENTION_DEFAULTS.outboxDays},
    error_log_days INTEGER NOT NULL DEFAULT ${RETENTION_DEFAULTS.errorLogDays},
    orphan_file_days INTEGER NOT NULL DEFAULT ${RETENTION_DEFAULTS.orphanFileDays},
    last_sweep_at INTEGER,
    last_sweep_detail TEXT NOT NULL DEFAULT '{}',
    updated_at INTEGER NOT NULL,
    updated_by TEXT NOT NULL DEFAULT ''
  );
`);

{
  const existing = domainDatabase.prepare("SELECT id FROM manus_retention WHERE id = 'current'").get();
  if (!existing) {
    domainDatabase
      .prepare(`INSERT INTO manus_retention (id, trash_days, audit_days, outbox_days, error_log_days, orphan_file_days, updated_at, updated_by)
        VALUES ('current', ?, ?, ?, ?, ?, ?, '')`)
      .run(RETENTION_DEFAULTS.trashDays, RETENTION_DEFAULTS.auditDays, RETENTION_DEFAULTS.outboxDays,
        RETENTION_DEFAULTS.errorLogDays, RETENTION_DEFAULTS.orphanFileDays, Date.now());
  }
}

type PolicyRow = {
  trash_days: number; audit_days: number; outbox_days: number; error_log_days: number; orphan_file_days: number;
  last_sweep_at: number | null; last_sweep_detail: string; updated_at: number; updated_by: string;
};

function policyRow(): PolicyRow {
  return domainDatabase.prepare("SELECT * FROM manus_retention WHERE id = 'current'").get() as PolicyRow;
}

/** 天数是一个非负整数,上限十年 —— 一个手滑输进去的 `99999999` 只是一个不清理,写清楚更好。 */
function days(value: unknown, fallback: number): number {
  const number = Number(value);
  if (!Number.isFinite(number) || number < 0) return fallback;
  return Math.min(Math.floor(number), 3650);
}

export function retentionPolicy(): RetentionPolicy {
  const row = policyRow();
  return {
    trashDays: Number(row.trash_days),
    auditDays: Number(row.audit_days),
    outboxDays: Number(row.outbox_days),
    errorLogDays: Number(row.error_log_days),
    orphanFileDays: Number(row.orphan_file_days),
    updatedAt: Number(row.updated_at),
    updatedBy: row.updated_by ?? '',
  };
}

export type RetentionPatch = Partial<Omit<RetentionPolicy, 'updatedAt' | 'updatedBy'>>;

/** 写策略。没给的键保持原值 —— 一个只想改回收站天数的表单不该顺手把审计天数写回默认。 */
export function saveRetentionPolicy(patch: RetentionPatch, actor?: Pick<DomainActor, 'id'>, now = Date.now()): RetentionPolicy {
  const current = retentionPolicy();
  const next = {
    trashDays: patch.trashDays === undefined ? current.trashDays : days(patch.trashDays, current.trashDays),
    auditDays: patch.auditDays === undefined ? current.auditDays : days(patch.auditDays, current.auditDays),
    outboxDays: patch.outboxDays === undefined ? current.outboxDays : days(patch.outboxDays, current.outboxDays),
    errorLogDays: patch.errorLogDays === undefined ? current.errorLogDays : days(patch.errorLogDays, current.errorLogDays),
    orphanFileDays: patch.orphanFileDays === undefined ? current.orphanFileDays : days(patch.orphanFileDays, current.orphanFileDays),
  };
  domainDatabase
    .prepare(`UPDATE manus_retention SET trash_days = ?, audit_days = ?, outbox_days = ?, error_log_days = ?,
      orphan_file_days = ?, updated_at = ?, updated_by = ? WHERE id = 'current'`)
    .run(next.trashDays, next.auditDays, next.outboxDays, next.errorLogDays, next.orphanFileDays, now, actor?.id ?? '');
  return retentionPolicy();
}

export type SweepResult = {
  at: number;
  trash: number;
  audit: number;
  securityAudit: number;
  outbox: number;
  errorLogs: number;
  files: { rows: number; blobs: number };
};

export function lastSweep(): { at: number | null; detail: SweepResult | null } {
  const row = policyRow();
  if (!row.last_sweep_at) return { at: null, detail: null };
  try { return { at: Number(row.last_sweep_at), detail: JSON.parse(row.last_sweep_detail || '{}') as SweepResult }; }
  catch { return { at: Number(row.last_sweep_at), detail: null }; }
}

function tableExists(name: string): boolean {
  return Boolean(domainDatabase.prepare("SELECT 1 FROM sqlite_master WHERE type = 'table' AND name = ?").get(name));
}

function deleteOlderThan(sql: string, cutoff: number): number {
  try { return Number(domainDatabase.prepare(sql).run(cutoff).changes ?? 0); }
  catch { return 0; }
}

/**
 * 一趟清理。`0` 的那一项跳过,不是「清 0 天」。
 *
 * 回收站先清、附件后清,同一趟里完成:一条回收站记录被真正删掉的那一刻,它的附件才成为
 * 孤儿,而 `deleteOrphanFiles` 判的正是「还有没有活记录或回收站快照引用这个地址」。
 */
export async function sweepRetention(now = Date.now()): Promise<SweepResult> {
  const policy = retentionPolicy();
  const day = 86_400_000;
  const result: SweepResult = { at: now, trash: 0, audit: 0, securityAudit: 0, outbox: 0, errorLogs: 0, files: { rows: 0, blobs: 0 } };

  if (policy.trashDays > 0) {
    result.trash = deleteOlderThan('DELETE FROM manus_trash WHERE deleted_at <= ?', now - policy.trashDays * day);
  }
  if (policy.auditDays > 0) {
    const cutoff = now - policy.auditDays * day;
    result.audit = deleteOlderThan('DELETE FROM manus_audit WHERE at <= ?', cutoff);
    if (tableExists('manus_security_audit')) {
      result.securityAudit = deleteOlderThan('DELETE FROM manus_security_audit WHERE at <= ?', cutoff);
    }
  }
  if (policy.outboxDays > 0 && tableExists('manus_outbox')) {
    result.outbox = deleteOlderThan(
      "DELETE FROM manus_outbox WHERE status IN ('sent', 'failed') AND created_at <= ?",
      now - policy.outboxDays * day,
    );
  }
  if (policy.errorLogDays > 0) {
    result.errorLogs = pruneErrorLogs(policy.errorLogDays, now);
  }
  if (policy.orphanFileDays > 0) {
    result.files = await deleteOrphanFiles(policy.orphanFileDays * day, now);
  }

  domainDatabase.prepare("UPDATE manus_retention SET last_sweep_at = ?, last_sweep_detail = ? WHERE id = 'current'")
    .run(now, JSON.stringify(result));
  return result;
}

// ---------------------------------------------------------------------------------------
// 拉这根线的那只手
// ---------------------------------------------------------------------------------------

// 一天一趟。清理的粒度是天,所以更密只是白扫;更疏的话一份 `trashDays: 1` 的策略要两天
// 才生效。写法照 `outbox-sweep.ts`:进程内的 interval,不是平台调度 —— 一份在验收机器上
// `npm start` 起来的产品拿不到平台的 heartbeat。
const SWEEP_MS = 24 * 60 * 60 * 1000;
let timer: ReturnType<typeof setInterval> | null = null;
let sweeping: Promise<SweepResult> | null = null;

/** 定时器、手动跑和外部调度共用同一趟正在跑的清理。 */
export function runRetentionSweep(now = Date.now()): Promise<SweepResult> {
  if (sweeping) return sweeping;
  sweeping = sweepRetention(now).finally(() => { sweeping = null; });
  return sweeping;
}

export function startRetentionSweep() {
  // 测试里不起,理由同 `startOutboxSweep`:一个后台 interval 会让每个测试文件多挂一天才退出,
  // 而它做的每一件事都有一个可以直接调用的入口。
  if (timer || process.env.VITEST || process.env.NODE_ENV === 'test') return null;
  if (process.env.MANUS_RETENTION_SWEEP === '0') return null;
  // 起来之后先扫一趟(延迟一分钟,不和启动抢 I/O):一个每天重启一次的部署,永远等不到
  // 24 小时后的那一次。
  const first = setTimeout(() => {
    void runRetentionSweep().catch(error => console.warn('[retention] sweep failed', error instanceof Error ? error.message : error));
  }, 60_000);
  first.unref?.();
  timer = setInterval(() => {
    void runRetentionSweep().catch(error => console.warn('[retention] sweep failed', error instanceof Error ? error.message : error));
  }, SWEEP_MS);
  timer.unref?.();
  return timer;
}

export function stopRetentionSweep() {
  if (timer) clearInterval(timer);
  timer = null;
}

// ---------------------------------------------------------------------------------------
// 个人数据导出
// ---------------------------------------------------------------------------------------

export type PersonalExport = {
  exportedAt: number;
  subject: { actorId: string; role: string; identifier: string | null };
  account: Account | null;
  records: Array<{ entity: string; entityLabel: string; id: string; createdAt: number | null; updatedAt: number | null; data: Record<string, unknown> }>;
  audit: Array<{ id: string; entity: string; recordId: string; action: string; at: number; detail: unknown }>;
  securityAudit: Array<{ id: string; identifier: string; action: string; at: number }>;
  attachments: Array<{ id: string; name: string; mime: string; size: number; url: string; entity: string | null; recordId: string | null }>;
  notes: string[];
};

/** `user:<id>` 的身份对应的账号行;评测账号按标识找。 */
function accountFor(actor: DomainActor): Account | null {
  const bare = actor.id.startsWith('user:') ? actor.id.slice('user:'.length) : actor.id;
  return accountById(bare) ?? accountByIdentifier(actor.id) ?? accountByIdentifier(bare);
}

/**
 * 这个人的那一份。
 *
 * 「他的记录」有两个来源,合并去重:`owner_id` 是他的(拥有),以及审计里 `create` 是他做的
 * (创建 —— 一条后来被转交出去的记录仍然是他建的)。两个来源都要**再过一次授权**:用
 * `domainRepository.get(entity, id, actor)` 读,读不到的就不在导出里。这不是多此一举 ——
 * 一条他创建、后来被移出他可见范围的记录,导出不该把它送回给他。
 *
 * `repository` 是动态 import 的:它 import `file-storage`,而这个文件也 import 它 ——
 * 静态引用会把加载顺序变成一件要靠运气的事。
 */
export async function exportPersonalData(actor: DomainActor, now = Date.now()): Promise<PersonalExport> {
  const { domainRepository } = await import('./repository');
  const account = accountFor(actor);
  const notes: string[] = [];

  const owned = domainDatabase
    .prepare('SELECT entity, id, created_at, updated_at FROM manus_records WHERE owner_id = ? ORDER BY entity, created_at')
    .all(actor.id) as Array<{ entity: string; id: string; created_at: number; updated_at: number }>;
  const created = domainDatabase
    .prepare("SELECT DISTINCT entity, record_id AS id FROM manus_audit WHERE actor_id = ? AND action LIKE 'create%'")
    .all(actor.id) as Array<{ entity: string; id: string }>;

  const wanted = new Map<string, { entity: string; id: string; createdAt: number | null; updatedAt: number | null }>();
  for (const row of owned) {
    wanted.set(`${row.entity} ${row.id}`, { entity: row.entity, id: row.id, createdAt: Number(row.created_at), updatedAt: Number(row.updated_at) });
  }
  for (const row of created) {
    const key = `${row.entity} ${row.id}`;
    if (!wanted.has(key)) wanted.set(key, { entity: row.entity, id: row.id, createdAt: null, updatedAt: null });
  }

  const records: PersonalExport['records'] = [];
  const attachments: PersonalExport['attachments'] = [];
  let refused = 0;
  for (const item of wanted.values()) {
    const entity = domainPlan.entities.find(candidate => candidate.name === item.entity);
    if (!entity) continue;
    let data: Record<string, unknown>;
    try {
      data = domainRepository.get(item.entity, item.id, actor) as unknown as Record<string, unknown>;
    } catch {
      // 读不到(已删、已进回收站、这个身份没有授权):不在导出里,但要说有几条。
      refused += 1;
      continue;
    }
    records.push({
      entity: item.entity,
      entityLabel: entity.label || item.entity,
      id: item.id,
      createdAt: item.createdAt,
      updatedAt: item.updatedAt,
      data,
    });
    for (const value of Object.values(data)) {
      for (const candidate of Array.isArray(value) ? value : [value]) {
        const fileId = fileIdOf(candidate);
        if (!fileId) continue;
        const file = fileById(fileId);
        if (!file) continue;
        attachments.push({ id: file.id, name: file.name, mime: file.mime, size: file.size, url: `/api/files/${file.id}`, entity: file.entity, recordId: file.recordId });
      }
    }
  }
  if (refused > 0) notes.push(`${refused} record(s) created by this account are no longer readable by it and are not included.`);

  const audit = (domainDatabase
    .prepare('SELECT id, entity, record_id, action, at, detail FROM manus_audit WHERE actor_id = ? ORDER BY at DESC LIMIT 5000')
    .all(actor.id) as Array<{ id: string; entity: string; record_id: string; action: string; at: number; detail: string }>)
    .map(row => {
      let detail: unknown = row.detail;
      try { detail = JSON.parse(row.detail || '{}'); } catch { /* 原样留着 */ }
      return { id: row.id, entity: row.entity, recordId: row.record_id, action: row.action, at: Number(row.at), detail };
    });

  let securityAudit: PersonalExport['securityAudit'] = [];
  if (tableExists('manus_security_audit')) {
    securityAudit = (domainDatabase
      .prepare('SELECT id, identifier, action, at FROM manus_security_audit WHERE actor_id = ? OR identifier = ? ORDER BY at DESC LIMIT 5000')
      .all(actor.id, account?.identifier ?? actor.id) as Array<{ id: string; identifier: string; action: string; at: number }>)
      .map(row => ({ id: row.id, identifier: row.identifier, action: row.action, at: Number(row.at) }));
  }

  if (!account) notes.push('No account row is bound to this identity; the profile section is empty.');
  notes.push('Columns this identity may not read are absent from every record here: the export goes through the same authorization as the product.');

  return {
    exportedAt: now,
    subject: { actorId: actor.id, role: actor.role, identifier: account?.identifier ?? null },
    account,
    records,
    audit,
    securityAudit,
    attachments,
    notes,
  };
}

// ---------------------------------------------------------------------------------------
// 路由
// ---------------------------------------------------------------------------------------

type RouteRequest = { headers: Record<string, string | string[] | undefined> };
type RouteResponse = { status(code: number): RouteResponse; setHeader(name: string, value: string): unknown; json(body: unknown): unknown; end(chunk?: string): unknown };

/**
 * `GET /api/me/export.json` —— 本人的数据,一份 JSON 下载。
 *
 * 身份从请求票据里取,和 `audit.ts` 的 `ticketFrom` 是同一条路(Bearer / `x-manus-test-persona`
 * / `manus_eval_session` cookie)。没票据就是 401 —— 「我的数据」需要先知道「我」是谁,而
 * 一个匿名身份的那一份是空的,回一份空 JSON 比回 401 更容易被读成「你没有数据」。
 */
export function registerPersonalExportRoute(app: { get(path: string, handler: (req: RouteRequest, res: RouteResponse) => void): unknown }): void {
  app.get('/api/me/export.json', (req, res) => {
    void (async () => {
      const { ticketFrom } = await import('./audit');
      const { resolveEvalSession } = await import('./eval-session');
      const ticket = ticketFrom(req.headers);
      const actor = ticket ? resolveEvalSession(ticket, { touch: false }) : null;
      if (!actor) {
        res.status(401).json({ error: 'Sign in to export your own data' });
        return;
      }
      const payload = await exportPersonalData(actor);
      res.status(200);
      res.setHeader('Content-Type', 'application/json; charset=utf-8');
      res.setHeader('Content-Disposition', `attachment; filename="my-data-${new Date(payload.exportedAt).toISOString().slice(0, 10)}.json"`);
      res.setHeader('Cache-Control', 'no-store');
      res.json(payload);
    })().catch(error => {
      res.status(500).json({ error: error instanceof Error ? error.message : String(error) });
    });
  });
}

/** 给 `platformStatus` 用:错误日志现在有多大。 */
export function errorLogSize(): number {
  try {
    const file = errorLogPath();
    return existsSync(file) ? Number(statSync(file).size) : 0;
  } catch {
    return 0;
  }
}
