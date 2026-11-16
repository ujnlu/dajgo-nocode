// 站内通知 —— 一张按账号存的、有已读位的表,和三条往里写的来源。
//
// 发件箱(`manus_outbox`)是产品**往外**发的东西:飞书、邮件、Webhook。它有一份日志,但那份日志
// 是给操作员看「发出去没有」的,不是给收件人看「有人找我」的:一个收件人是产品内账号的消息
// (`payload.recipientIds` / `recipientRoles`),在这里镜像一份,铃铛才响得起来。
//
// 三条来源,只有一条要别人调:
// - **发件箱镜像**:`mirrorOutbox()` 按 `rowid`(插入序)游标增量扫 `manus_outbox`,不改
//   `integrations.ts`。读未读数或列表时顺手扫一趟(便宜:游标之后通常是零行),所以铃铛
//   30 秒轮询一次就是镜像的节拍。
// - **审批待办**:审批本身是 `manus_audit` 里 `approval:<policyId>` 的一行(见 `repository.ts`
//   的 `recordApproval`),同样按游标扫;一条没凑够人数的审批通知政策里其余审批人角色的账号,
//   凑够的那一条通知记录的归属人。
// - **直接调用**:`notify(...)` 给谁都能用 —— developer 的 Webhook 连续失败提醒管理员走
//   `notifyAdministrators(...)`。
//
// 账号从哪来:identity 的 `users.ts`(`listAccounts()`)是第一来源,可选导入 —— 那个文件在
// 这里是一个**变量**说明符的动态 import,不存在时 TypeScript 不会因为它红,运行时也只是退到
// 契约里的评测账号(`evalAccess.accounts`,id 形如 `eval:<identifier>`)和 persona 身份
// (`persona-<role>`)。
//
// 不 import `../_core/*`,不 import `./repository`(后者的 create 入口会挂 `quota.ts` 的钩子,
// 从这里再绕回去就是一个环),也不 import `zod` —— 过程在 `engagement-router.ts`,这个文件要能被
// `node --test` 直接加载。
import { randomUUID } from 'node:crypto';
import { domainDatabase } from './database';
import { domainPlan } from './plan';
import { approvalPolicyFor } from './approval-policy';
import { isAdministrator } from './administration';

export type NotificationKind = 'message' | 'approval' | 'system' | 'webhook';

export type Notification = {
  id: string;
  accountId: string;
  title: string;
  body: string;
  link: string | null;
  kind: NotificationKind;
  createdAt: number;
  readAt: number | null;
};

domainDatabase.exec(`
  CREATE TABLE IF NOT EXISTS manus_notifications (
    id TEXT PRIMARY KEY,
    account_id TEXT NOT NULL,
    title TEXT NOT NULL,
    body TEXT NOT NULL DEFAULT '',
    link TEXT,
    kind TEXT NOT NULL DEFAULT 'system',
    dedupe_key TEXT,
    created_at INTEGER NOT NULL,
    read_at INTEGER
  );
  CREATE INDEX IF NOT EXISTS manus_notifications_account
    ON manus_notifications(account_id, read_at, created_at DESC, id DESC);
  CREATE UNIQUE INDEX IF NOT EXISTS manus_notifications_dedupe
    ON manus_notifications(dedupe_key) WHERE dedupe_key IS NOT NULL;
  CREATE TABLE IF NOT EXISTS manus_notification_cursors (
    source TEXT PRIMARY KEY,
    at INTEGER NOT NULL DEFAULT 0,
    id TEXT NOT NULL DEFAULT ''
  );
`);
// 第一版的游标是 `(at, id)`;老库补上 `seq`。`at` / `id` 两列留着不动 —— 删掉要重建整张表,
// 而它们现在只是历史,读的是 `seq`。老库的 `seq` 落在默认的 0 上,于是第一次扫从头来一趟:
// 这正是要的,那些被旧游标跳过的行借这一趟补回来,而且补得起(见 `readCursor` 的说明)。
{
  const columns = (domainDatabase.prepare('PRAGMA table_info(manus_notification_cursors)').all() as { name: string }[]).map(column => column.name);
  if (!columns.includes('seq')) domainDatabase.exec('ALTER TABLE manus_notification_cursors ADD COLUMN seq INTEGER NOT NULL DEFAULT 0');
}

const KINDS: readonly NotificationKind[] = ['message', 'approval', 'system', 'webhook'];

type Row = {
  id: string; account_id: string; title: string; body: string; link: string | null;
  kind: string; created_at: number; read_at: number | null;
};

function rowOf(row: Row): Notification {
  return {
    id: row.id,
    accountId: row.account_id,
    title: row.title,
    body: row.body,
    link: row.link,
    kind: (KINDS as readonly string[]).includes(row.kind) ? row.kind as NotificationKind : 'system',
    createdAt: Number(row.created_at),
    readAt: row.read_at === null || row.read_at === undefined ? null : Number(row.read_at),
  };
}

/* ------------------------------------------------------------ accounts */

type Account = { id: string; role: string };
type UsersModule = { listAccounts?: () => unknown };

let usersModule: UsersModule | null = null;
// 变量说明符:identity 的 `users.ts` 还没到时,`tsc` 不因为它红,运行时 catch 掉。
const USERS_SPECIFIER = './users';
void import(/* @vite-ignore */ USERS_SPECIFIER).then(module => { usersModule = module as UsersModule; }).catch(() => { usersModule = null; });

function identityAccounts(): Account[] | null {
  const list = usersModule?.listAccounts;
  if (typeof list !== 'function') return null;
  try {
    const raw = list();
    if (!Array.isArray(raw)) return null;
    return raw.flatMap(item => {
      const record = item as Record<string, unknown>;
      const id = typeof record.id === 'string' ? record.id : typeof record.identifier === 'string' ? record.identifier : null;
      const role = typeof record.role === 'string' ? record.role : null;
      const disabled = record.status === 'disabled' || record.disabled === true || record.active === false;
      return id && role && !disabled ? [{ id, role }] : [];
    });
  } catch { return null; }
}

function contractAccounts(): Account[] {
  const declared = (domainPlan as { evalAccess?: { accounts?: Array<{ identifier?: string; role?: string }> } }).evalAccess?.accounts ?? [];
  const accounts = declared.flatMap(account => typeof account.identifier === 'string' && typeof account.role === 'string'
    ? [{ id: `eval:${account.identifier.toLocaleLowerCase('en')}`, role: account.role }] : []);
  if (accounts.length > 0) return accounts;
  // 没有评测账号的产品:身份是 `persona-<role>`,一角色一人。
  return domainPlan.policies
    .filter(policy => policy.kind === 'role' && policy.id !== '__unauthenticated__')
    .map(policy => ({ id: `persona-${policy.id}`, role: policy.id }));
}

/** 产品里所有能收通知的账号;identity 的账号表优先,没有就退到契约。 */
export function notifiableAccounts(): Account[] {
  // `??` 只挡 null/undefined,而一张**空的**账号表返回的是 `[]` —— 于是一个还没邀请过任何人
  // 的产品永远退不到契约角色,审批与发件箱的镜像通知一条都发不出去。要的是「没有账号就退」,
  // 不是「没有这张表就退」。
  const accounts = identityAccounts();
  return accounts && accounts.length > 0 ? accounts : contractAccounts();
}

export function accountsByRole(role: string): Account[] {
  return notifiableAccounts().filter(account => account.role === role);
}

/* --------------------------------------------------------------- write */

export type NotifyInput = {
  accountId: string;
  title: string;
  body?: string;
  link?: string | null;
  kind?: NotificationKind;
  /** 同一件事只通知一次;重复入队返回 null。 */
  dedupeKey?: string;
};

/** 写一条通知。返回 id;`dedupeKey` 已存在时返回 null。 */
export function notify(input: NotifyInput, now = Date.now()): string | null {
  const accountId = String(input.accountId ?? '').trim();
  const title = String(input.title ?? '').trim();
  if (!accountId || !title) return null;
  if (input.dedupeKey) {
    const existing = domainDatabase.prepare('SELECT id FROM manus_notifications WHERE dedupe_key = ?').get(input.dedupeKey) as { id?: string } | undefined;
    if (existing?.id) return null;
  }
  const id = randomUUID();
  domainDatabase.prepare(`INSERT INTO manus_notifications (id, account_id, title, body, link, kind, dedupe_key, created_at, read_at)
    VALUES (?, ?, ?, ?, ?, ?, ?, ?, NULL)`)
    .run(id, accountId, title.slice(0, 200), String(input.body ?? '').slice(0, 2000), input.link ?? null,
      input.kind && KINDS.includes(input.kind) ? input.kind : 'system', input.dedupeKey ?? null, now);
  return id;
}

/** 给某个角色的每个账号各发一条。返回写成的条数。 */
export function notifyRole(role: string, input: Omit<NotifyInput, 'accountId'>, now = Date.now()): number {
  let written = 0;
  for (const account of accountsByRole(role)) {
    if (notify({ ...input, accountId: account.id, dedupeKey: input.dedupeKey ? `${input.dedupeKey}:${account.id}` : undefined }, now)) written += 1;
  }
  return written;
}

/** 管理员(契约里 `access: '*'` 的角色)每人一条 —— Webhook 连续失败、配额告急都走这里。 */
export function notifyAdministrators(input: Omit<NotifyInput, 'accountId'>, now = Date.now()): number {
  let written = 0;
  for (const account of notifiableAccounts()) {
    if (!isAdministrator({ role: account.role })) continue;
    if (notify({ ...input, accountId: account.id, dedupeKey: input.dedupeKey ? `${input.dedupeKey}:${account.id}` : undefined }, now)) written += 1;
  }
  return written;
}

/* ---------------------------------------------------------------- read */

export function unreadCount(accountId: string): number {
  mirrorSources();
  const row = domainDatabase.prepare('SELECT COUNT(*) AS n FROM manus_notifications WHERE account_id = ? AND read_at IS NULL').get(accountId) as { n: number };
  return Number(row?.n ?? 0);
}

export type NotificationPage = { items: Notification[]; nextCursor: string | null };

function parseCursor(cursor: string | undefined): { at: number; id: string } | null {
  if (!cursor) return null;
  const at = Number(cursor.slice(0, cursor.indexOf(':')));
  const id = cursor.slice(cursor.indexOf(':') + 1);
  return Number.isFinite(at) && id ? { at, id } : null;
}

export function listNotifications(accountId: string, options: { limit?: number; cursor?: string; unreadOnly?: boolean } = {}): NotificationPage {
  mirrorSources();
  const limit = Math.max(1, Math.min(options.limit ?? 20, 100));
  const cursor = parseCursor(options.cursor);
  const rows = domainDatabase.prepare(`SELECT * FROM manus_notifications
    WHERE account_id = ?
      AND (? = 0 OR read_at IS NULL)
      AND (? IS NULL OR created_at < ? OR (created_at = ? AND id < ?))
    ORDER BY created_at DESC, id DESC LIMIT ?`)
    .all(accountId, options.unreadOnly ? 1 : 0, cursor?.at ?? null, cursor?.at ?? 0, cursor?.at ?? 0, cursor?.id ?? '', limit + 1) as Row[];
  const items = rows.slice(0, limit).map(rowOf);
  const last = items[items.length - 1];
  return { items, nextCursor: rows.length > limit && last ? `${last.createdAt}:${last.id}` : null };
}

/** 标已读;传 `accountId` 时只动这个账号自己的行。返回改动的条数。 */
export function markRead(ids: readonly string[], accountId?: string, now = Date.now()): number {
  let changed = 0;
  const statement = domainDatabase.prepare('UPDATE manus_notifications SET read_at = ? WHERE id = ? AND read_at IS NULL AND (? IS NULL OR account_id = ?)');
  for (const id of ids) changed += Number(statement.run(now, id, accountId ?? null, accountId ?? '').changes);
  return changed;
}

export function markAllRead(accountId: string, now = Date.now()): number {
  return Number(domainDatabase.prepare('UPDATE manus_notifications SET read_at = ? WHERE account_id = ? AND read_at IS NULL').run(now, accountId).changes);
}

/* -------------------------------------------------------------- mirror */

/**
 * 游标是**插入序**(`rowid`),不是时间。
 *
 * 原来是 `(created_at, id)`:同一毫秒内的行按 `id` 决胜负。而这两张表的 id 都不是单调的 ——
 * `manus_outbox` 是 `out_<毫秒 base36>_<8 位随机>`(同毫秒时前缀相同,比的是那 8 位随机),
 * `manus_audit` 干脆是 `randomUUID()`。于是同一毫秒落库的下一行有大约一半概率排在游标 id
 * **之下**,而 `WHERE ... AND id > ?` 会把它跳过,游标又只前进不回头 —— 那条消息就永远不会
 * 镜像成通知,用户永远收不到,而且不报错。`adapter-engagement.test.mjs` 里那条镜像用例
 * 12 次红 3 次,红的正是这个:两次 enqueue 撞进了同一毫秒。
 *
 * `rowid` 按插入顺序单调递增,同毫秒也分得开,所以不需要决胜键。两张表都是普通 rowid 表
 * (`id TEXT PRIMARY KEY`,没有 `WITHOUT ROWID`),这一列本来就在。
 *
 * 重扫一行的代价是零:两个镜像每一条 `notify` 都带 `dedupeKey`,而 `manus_notifications`
 * 的 `dedupe_key` 上有唯一索引、且 `retention.ts` 从不清理这张表 —— 命中就返回 `null`。
 * 所以游标只是省一次扫描,不承担正确性;宁可重扫,不可漏扫。
 */
type Cursor = { seq: number };

function readCursor(source: string, table: string): Cursor {
  const row = domainDatabase.prepare('SELECT seq FROM manus_notification_cursors WHERE source = ?').get(source) as { seq: number } | undefined;
  const seq = row ? Number(row.seq) : 0;
  // 游标跑到表尾之后 = 那张表被清空过(`retention.ts` 按 `at <= cutoff` 删,删光时 `rowid`
  // 从 1 重新发号)。不复位的话新行的 rowid 全在游标之下,一条都不会再被镜像。
  const top = domainDatabase.prepare(`SELECT MAX(rowid) AS top FROM ${table}`).get() as { top: number | null } | undefined;
  return { seq: seq > Number(top?.top ?? 0) ? 0 : seq };
}

function writeCursor(source: string, cursor: Cursor) {
  domainDatabase.prepare('INSERT INTO manus_notification_cursors (source, seq) VALUES (?, ?) ON CONFLICT(source) DO UPDATE SET seq = excluded.seq')
    .run(source, cursor.seq);
}

/** 通知里指向记录的链接:客户端(`notifications-bell.tsx`)把它解析成那个实体的详情页。 */
export function recordLink(entity: string, recordId: string): string {
  return `record:${entity}/${encodeURIComponent(recordId)}`;
}

const MIRROR_BATCH = 200;

/** 发件箱里发给产品内账号的消息,每人镜像一条。返回新写的条数。 */
export function mirrorOutbox(now = Date.now()): number {
  const cursor = readCursor('outbox', 'manus_outbox');
  const rows = domainDatabase.prepare(`SELECT rowid AS seq, id, title, body, payload, created_at FROM manus_outbox
    WHERE rowid > ?
    ORDER BY rowid ASC LIMIT ?`)
    .all(cursor.seq, MIRROR_BATCH) as { seq: number; id: string; title: string; body: string; payload: string; created_at: number }[];
  let written = 0;
  for (const row of rows) {
    let payload: Record<string, unknown> = {};
    try { payload = JSON.parse(row.payload || '{}') as Record<string, unknown>; } catch { payload = {}; }
    const ids = new Set<string>();
    if (Array.isArray(payload.recipientIds)) for (const id of payload.recipientIds) if (typeof id === 'string' && id) ids.add(id);
    if (Array.isArray(payload.recipientRoles)) {
      for (const role of payload.recipientRoles) if (typeof role === 'string') for (const account of accountsByRole(role)) ids.add(account.id);
    }
    const link = typeof payload.entity === 'string' && typeof payload.recordId === 'string' ? recordLink(payload.entity, payload.recordId) : null;
    for (const accountId of ids) {
      if (notify({ accountId, title: row.title, body: row.body, link, kind: 'message', dedupeKey: `outbox:${row.id}:${accountId}` }, now)) written += 1;
    }
    writeCursor('outbox', { seq: Number(row.seq) });
  }
  return written;
}

function approvalsInState(entity: string, recordId: string, action: string, state: string): Set<string> {
  const rows = domainDatabase.prepare('SELECT actor_id, detail FROM manus_audit WHERE entity = ? AND record_id = ? AND action = ?')
    .all(entity, recordId, action) as { actor_id: string; detail: string }[];
  const approvers = new Set<string>();
  for (const row of rows) {
    try { if ((JSON.parse(row.detail) as { state?: unknown }).state === state) approvers.add(row.actor_id); } catch { /* 不算 */ }
  }
  return approvers;
}

function recordTitle(entity: string, recordId: string): string {
  const declared = domainPlan.entities.find(candidate => candidate.name === entity);
  const row = domainDatabase.prepare('SELECT data, owner_id FROM manus_records WHERE entity = ? AND id = ?').get(entity, recordId) as { data: string; owner_id: string | null } | undefined;
  if (!row) return declared?.label ?? entity;
  try {
    const data = JSON.parse(row.data) as Record<string, unknown>;
    const primary = declared ? data[declared.primaryField] : undefined;
    return typeof primary === 'string' && primary.trim() ? `${declared?.label ?? entity} · ${primary}` : declared?.label ?? entity;
  } catch { return declared?.label ?? entity; }
}

function recordOwner(entity: string, recordId: string): string | null {
  const row = domainDatabase.prepare('SELECT owner_id FROM manus_records WHERE entity = ? AND id = ?').get(entity, recordId) as { owner_id: string | null } | undefined;
  return row?.owner_id ?? null;
}

/** 审计里每一条新审批:没凑够的通知其余审批人,凑够的通知记录归属人。返回新写的条数。 */
export function mirrorApprovals(now = Date.now()): number {
  const cursor = readCursor('approvals', 'manus_audit');
  const rows = domainDatabase.prepare(`SELECT rowid AS seq, id, entity, record_id, action, actor_id, at, detail FROM manus_audit
    WHERE action LIKE 'approval:%' AND rowid > ?
    ORDER BY rowid ASC LIMIT ?`)
    .all(cursor.seq, MIRROR_BATCH) as { seq: number; id: string; entity: string; record_id: string; action: string; actor_id: string; at: number; detail: string }[];
  let written = 0;
  for (const row of rows) {
    writeCursor('approvals', { seq: Number(row.seq) });
    let state = '';
    try { state = String((JSON.parse(row.detail) as { state?: unknown }).state ?? ''); } catch { state = ''; }
    const policy = approvalPolicyFor(domainPlan, row.entity, row.action.slice('approval:'.length));
    if (!policy) continue;
    const approvers = approvalsInState(row.entity, row.record_id, row.action, state);
    const title = recordTitle(row.entity, row.record_id);
    const link = recordLink(row.entity, row.record_id);
    if (approvers.size >= policy.requiredApprovals) {
      const owner = recordOwner(row.entity, row.record_id);
      if (owner && notify({ accountId: owner, title, body: `approved ${approvers.size}/${policy.requiredApprovals}`, link, kind: 'approval', dedupeKey: `approval-done:${row.entity}:${row.record_id}:${state}:${owner}` }, now)) written += 1;
      continue;
    }
    for (const role of policy.approverRoles) {
      for (const account of accountsByRole(role)) {
        if (approvers.has(account.id)) continue;
        if (notify({ accountId: account.id, title, body: `pending ${approvers.size}/${policy.requiredApprovals}`, link, kind: 'approval', dedupeKey: `approval-pending:${row.entity}:${row.record_id}:${state}:${account.id}` }, now)) written += 1;
      }
    }
  }
  return written;
}

/** 两条扫描来源各扫一趟。读路径顺手调;扫挂了不影响读。 */
export function mirrorSources(now = Date.now()): { outbox: number; approvals: number } {
  let outbox = 0;
  let approvals = 0;
  try { outbox = mirrorOutbox(now); } catch (error) { console.warn('[notifications] outbox mirror failed', error instanceof Error ? error.message : error); }
  try { approvals = mirrorApprovals(now); } catch (error) { console.warn('[notifications] approval mirror failed', error instanceof Error ? error.message : error); }
  return { outbox, approvals };
}
