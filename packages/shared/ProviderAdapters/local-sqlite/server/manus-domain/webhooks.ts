// 出向 Webhook —— 记录一有变动就把事件 POST 到订阅者那里,签名、重试、可回放。
//
// 事件从 `manus_audit` 来,不从仓储的写路径插钩子:审计表已经是「每一次写入一行」的账本,
// 页面、助手、REST、工作流写的都在里面,扫它一张表等于接上了所有入口。游标(最后扫到的
// rowid)存在库里,重启不丢不重。
//
// 事件名 `<entity>.<action>`:create / update / delete / transition / restore / purge /
// record_action / workflow_create,以及审批留下的 action。审计里 `transition:<标签>` 折成
// `transition`,标签放进 payload。订阅时的过滤支持 `Task.create`、`Task.*`、`*.create`、`*`。
//
// 投递:HMAC-SHA256 签 `${timestamp}.${body}`,头 `X-Signature: sha256=…`、`X-Event-Id`、
// `X-Timestamp`。失败按 1m、5m、30m、2h、12h 退避,5 次后标 failed;一个订阅连续 20 次失败
// 自动暂停并通知管理员(站内通知,`notifications.ts` 不在时只记日志)。传输可注入,测试用
// 内存 fetch。
import { createHmac, randomBytes, randomUUID, timingSafeEqual } from 'node:crypto';
import { domainDatabase } from './database';
import { decryptSecret, encryptSecret } from './assistant-settings';
import { domainPlan } from './plan';
import { domainRepository } from './repository';
import type { DomainActor } from './types';

export const WEBHOOK_BACKOFF_MS = [60_000, 300_000, 1_800_000, 7_200_000, 43_200_000] as const;
export const WEBHOOK_MAX_ATTEMPTS = WEBHOOK_BACKOFF_MS.length;
export const WEBHOOK_PAUSE_AFTER_FAILURES = 20;
const SCAN_BATCH = 500;
const DELIVER_BATCH = 50;
const REQUEST_TIMEOUT_MS = 10_000;
const SUMMARY_LENGTH = 300;

domainDatabase.exec(`
  CREATE TABLE IF NOT EXISTS manus_webhooks (
    id TEXT PRIMARY KEY,
    name TEXT NOT NULL,
    url TEXT NOT NULL,
    secret_ciphertext TEXT NOT NULL,
    events TEXT NOT NULL DEFAULT '["*"]',
    enabled INTEGER NOT NULL DEFAULT 1,
    failures INTEGER NOT NULL DEFAULT 0,
    paused INTEGER NOT NULL DEFAULT 0,
    created_by TEXT NOT NULL,
    created_at INTEGER NOT NULL,
    updated_at INTEGER NOT NULL,
    since_rowid INTEGER NOT NULL DEFAULT 0
  );
  CREATE TABLE IF NOT EXISTS manus_webhook_deliveries (
    id TEXT PRIMARY KEY,
    event_id TEXT NOT NULL,
    webhook_id TEXT NOT NULL,
    event TEXT NOT NULL,
    payload TEXT NOT NULL,
    status TEXT NOT NULL,
    attempts INTEGER NOT NULL DEFAULT 0,
    next_at INTEGER,
    response_status INTEGER,
    response_summary TEXT,
    created_at INTEGER NOT NULL,
    updated_at INTEGER NOT NULL
  );
  CREATE INDEX IF NOT EXISTS manus_webhook_deliveries_due
    ON manus_webhook_deliveries(status, next_at);
  CREATE INDEX IF NOT EXISTS manus_webhook_deliveries_webhook
    ON manus_webhook_deliveries(webhook_id, created_at DESC);
  CREATE TABLE IF NOT EXISTS manus_webhook_cursor (
    id INTEGER PRIMARY KEY CHECK (id = 1),
    audit_rowid INTEGER NOT NULL
  );
`);
// 第一次装上:从「现在」开始,不把历史审计整张重放给一个刚配好的订阅。
{
  const cursor = domainDatabase.prepare('SELECT audit_rowid FROM manus_webhook_cursor WHERE id = 1').get() as { audit_rowid: number } | undefined;
  if (!cursor) {
    const max = (domainDatabase.prepare('SELECT COALESCE(MAX(rowid), 0) AS max FROM manus_audit').get() as { max: number }).max;
    domainDatabase.prepare('INSERT INTO manus_webhook_cursor (id, audit_rowid) VALUES (1, ?)').run(Number(max));
  }
}

type WebhookRow = {
  id: string; name: string; url: string; secret_ciphertext: string; events: string; enabled: number;
  failures: number; paused: number; created_by: string; created_at: number; updated_at: number;
  /** 订阅建立时审计表的 rowid:它之前的事件不属于这个订阅。 */
  since_rowid: number;
};
type DeliveryRow = {
  id: string; event_id: string; webhook_id: string; event: string; payload: string; status: string; attempts: number;
  next_at: number | null; response_status: number | null; response_summary: string | null; created_at: number; updated_at: number;
};

export type WebhookView = {
  id: string;
  name: string;
  url: string;
  events: string[];
  enabled: boolean;
  /** 连续失败次数;成功一次归零。 */
  failures: number;
  /** 连续失败到阈值后自动暂停;管理员恢复(保存)时清掉。 */
  paused: boolean;
  createdBy: string;
  createdAt: number;
  updatedAt: number;
  /** 密文解不开(密钥材料换了):投递会失败,要重新填 secret。 */
  stale?: boolean;
};

export type DeliveryStatus = 'pending' | 'delivered' | 'failed';

export type DeliveryView = {
  id: string;
  eventId: string;
  webhookId: string;
  event: string;
  payload: Record<string, unknown>;
  status: DeliveryStatus;
  attempts: number;
  nextAt: number | null;
  responseStatus: number | null;
  responseSummary: string | null;
  createdAt: number;
  updatedAt: number;
};

export type WebhookEvent = {
  id: string;
  event: string;
  entity: string;
  recordId: string;
  action: string;
  actorId: string;
  at: number;
  /** 审计行的 detail(写入的值);审批/转移的附加信息也在这里。 */
  detail: unknown;
  /** 记录此刻的快照,以管理员视角读;读不到(已删、没有管理员角色)就是 null。 */
  data: Record<string, unknown> | null;
  transition?: string;
};

export type WebhookTransport = (url: string, init: { method: 'POST'; headers: Record<string, string>; body: string; signal?: AbortSignal }) => Promise<{ status: number; text(): Promise<string> }>;

let transportOverride: WebhookTransport | null = null;

/** 测试用:把 fetch 换成内存里的处理器。 */
export function setWebhookTransportForTests(transport: WebhookTransport | null): void {
  transportOverride = transport;
}

function parseEvents(raw: string): string[] {
  try { const parsed = JSON.parse(raw) as unknown; return Array.isArray(parsed) ? parsed.filter((item): item is string => typeof item === 'string') : ['*']; }
  catch { return ['*']; }
}

function toView(row: WebhookRow): WebhookView {
  return {
    id: row.id, name: row.name, url: row.url, events: parseEvents(row.events), enabled: row.enabled === 1,
    failures: row.failures, paused: row.paused === 1, createdBy: row.created_by, createdAt: row.created_at, updatedAt: row.updated_at,
    ...(decryptSecret(row.secret_ciphertext) === null ? { stale: true } : {}),
  };
}

function toDelivery(row: DeliveryRow): DeliveryView {
  let payload: Record<string, unknown> = {};
  try { const parsed = JSON.parse(row.payload) as unknown; if (parsed && typeof parsed === 'object') payload = parsed as Record<string, unknown>; } catch { /* 留空 */ }
  return {
    id: row.id, eventId: row.event_id, webhookId: row.webhook_id, event: row.event, payload,
    status: row.status === 'delivered' || row.status === 'failed' ? row.status : 'pending',
    attempts: row.attempts, nextAt: row.next_at ?? null, responseStatus: row.response_status ?? null,
    responseSummary: row.response_summary ?? null, createdAt: row.created_at, updatedAt: row.updated_at,
  };
}

function webhookRows(): WebhookRow[] {
  return domainDatabase.prepare('SELECT * FROM manus_webhooks ORDER BY created_at DESC').all() as WebhookRow[];
}

function webhookRow(id: string): WebhookRow | undefined {
  return domainDatabase.prepare('SELECT * FROM manus_webhooks WHERE id = ?').get(id) as WebhookRow | undefined;
}

export function listWebhooks(): WebhookView[] {
  return webhookRows().map(toView);
}

export function webhookById(id: string): WebhookView | null {
  const row = webhookRow(id);
  return row ? toView(row) : null;
}

/** 用户写的 `Task.create, Task.*` → 规整的过滤列表;空 = 全部。 */
export function normaliseEvents(input: readonly string[] | string | undefined): string[] {
  const raw = typeof input === 'string' ? input.split(/[,\s，、]+/u) : input ?? [];
  const cleaned = [...new Set(raw.map(item => item.trim()).filter(Boolean))];
  for (const pattern of cleaned) {
    if (!/^(?:\*|[A-Za-z0-9_]+)\.(?:\*|[A-Za-z0-9_:-]+)$/u.test(pattern) && pattern !== '*') {
      throw new Error(`Event filter must read <entity>.<action>, <entity>.* or *, not ${pattern}`);
    }
  }
  return cleaned.length === 0 ? ['*'] : cleaned;
}

export function eventMatches(patterns: readonly string[], event: string): boolean {
  const [entity, action] = event.split('.', 2);
  return patterns.some(pattern => {
    if (pattern === '*') return true;
    const [wantEntity, wantAction] = pattern.split('.', 2);
    return (wantEntity === '*' || wantEntity === entity) && (wantAction === '*' || wantAction === action);
  });
}

/** 这个产品能发出的事件名目录,给订阅表单的勾选用。 */
export function webhookEventCatalogue(): string[] {
  const out: string[] = ['*'];
  for (const entity of domainPlan.entities) {
    out.push(`${entity.name}.*`);
    for (const action of ['create', 'update', 'delete']) out.push(`${entity.name}.${action}`);
    if (domainPlan.stateMachines.some(machine => machine.entity === entity.name)) out.push(`${entity.name}.transition`);
    if (domainPlan.actions.some(action => action.entity === entity.name)) out.push(`${entity.name}.record_action`);
  }
  return out;
}

/** 新建返回一次明文 secret;更新不送 secret = 沿用。保存一个暂停中的订阅会把它恢复。 */
export function saveWebhook(input: {
  id?: string; name: string; url: string; secret?: string; events?: readonly string[] | string; enabled?: boolean; createdBy: string;
}): { webhook: WebhookView; secret?: string } {
  const existing = input.id ? webhookRow(input.id) : undefined;
  if (input.id && !existing) throw new Error('No such webhook');
  const url = input.url.trim();
  if (!/^https?:\/\/\S+$/u.test(url)) throw new Error('A webhook needs an http(s) URL');
  const name = input.name.trim() || url;
  const events = input.events === undefined ? (existing ? parseEvents(existing.events) : ['*']) : normaliseEvents(input.events);
  let secret = input.secret?.trim() || '';
  let generated: string | undefined;
  if (!secret) {
    if (existing) secret = decryptSecret(existing.secret_ciphertext) ?? '';
    if (!secret) { secret = `whsec_${randomBytes(24).toString('base64url')}`; generated = secret; }
  } else if (!existing) {
    generated = secret;
  }
  const id = existing?.id ?? randomBytes(8).toString('hex');
  const now = Date.now();
  // 新订阅从「现在」起:它之前的审计行不补投。
  const since = existing ? existing.since_rowid : Number((domainDatabase.prepare('SELECT COALESCE(MAX(rowid), 0) AS max FROM manus_audit').get() as { max: number }).max);
  domainDatabase.prepare(`
    INSERT INTO manus_webhooks (id, name, url, secret_ciphertext, events, enabled, failures, paused, created_by, created_at, updated_at, since_rowid)
    VALUES (?, ?, ?, ?, ?, ?, 0, 0, ?, ?, ?, ?)
    ON CONFLICT(id) DO UPDATE SET name = excluded.name, url = excluded.url, secret_ciphertext = excluded.secret_ciphertext,
      events = excluded.events, enabled = excluded.enabled, failures = 0, paused = 0, updated_at = excluded.updated_at
  `).run(id, name, url, encryptSecret(secret), JSON.stringify(events), input.enabled === false ? 0 : 1, existing?.created_by ?? input.createdBy, existing?.created_at ?? now, now, since);
  return { webhook: toView(webhookRow(id)!), ...(generated ? { secret: generated } : {}) };
}

export function deleteWebhook(id: string): void {
  domainDatabase.prepare('DELETE FROM manus_webhook_deliveries WHERE webhook_id = ?').run(id);
  domainDatabase.prepare('DELETE FROM manus_webhooks WHERE id = ?').run(id);
}

// —— 签名 ————————————————————————————————————————————————————————————————————

export function signWebhookBody(secret: string, timestamp: number | string, body: string): string {
  return `sha256=${createHmac('sha256', secret).update(`${timestamp}.${body}`, 'utf8').digest('hex')}`;
}

/** 订阅方核验用(也是测试里核验的那一把):常量时间比较。 */
export function verifyWebhookSignature(secret: string, timestamp: number | string, body: string, signature: string): boolean {
  const expected = Buffer.from(signWebhookBody(secret, timestamp, body), 'utf8');
  const given = Buffer.from(signature, 'utf8');
  return expected.length === given.length && timingSafeEqual(expected, given);
}

// —— 事件来源:扫审计表 ————————————————————————————————————————————————————————

function administratorActor(): DomainActor | null {
  const role = domainPlan.policies.find(policy => policy.kind === 'role' && policy.definition.access === '*');
  return role ? { id: 'webhook', role: role.id } : null;
}

function snapshotOf(entity: string, recordId: string): Record<string, unknown> | null {
  const actor = administratorActor();
  if (!actor) return null;
  try { return domainRepository.get(entity, recordId, actor) as Record<string, unknown>; }
  catch { return null; }
}

function eventNameOf(action: string): { action: string; transition?: string } {
  const move = /^transition:(.*)$/u.exec(action);
  if (move) return { action: 'transition', transition: move[1] };
  return { action: action.replace(/\./gu, '_') };
}

type AuditRow = { rowid: number; id: string; entity: string; record_id: string; action: string; actor_id: string; at: number; detail: string };

function cursorValue(): number {
  return Number((domainDatabase.prepare('SELECT audit_rowid FROM manus_webhook_cursor WHERE id = 1').get() as { audit_rowid: number }).audit_rowid);
}

/** 把游标之后的审计行变成投递任务。返回 `{ scanned, queued }`。 */
export function scanAuditForWebhookEvents(now = Date.now()): { scanned: number; queued: number } {
  const subscriptions = webhookRows().filter(row => row.enabled === 1 && row.paused === 0).map(row => ({ id: row.id, events: parseEvents(row.events), since: row.since_rowid }));
  const since = cursorValue();
  const rows = domainDatabase.prepare('SELECT rowid, id, entity, record_id, action, actor_id, at, detail FROM manus_audit WHERE rowid > ? ORDER BY rowid ASC LIMIT ?').all(since, SCAN_BATCH) as AuditRow[];
  if (rows.length === 0) return { scanned: 0, queued: 0 };
  let queued = 0;
  const insert = domainDatabase.prepare(`
    INSERT INTO manus_webhook_deliveries (id, event_id, webhook_id, event, payload, status, attempts, next_at, response_status, response_summary, created_at, updated_at)
    VALUES (?, ?, ?, ?, ?, 'pending', 0, ?, NULL, NULL, ?, ?)
  `);
  for (const row of rows) {
    const named = eventNameOf(row.action);
    const event = `${row.entity}.${named.action}`;
    const targets = subscriptions.filter(subscription => row.rowid > subscription.since && eventMatches(subscription.events, event));
    if (targets.length === 0) continue;
    let detail: unknown = null;
    try { detail = JSON.parse(row.detail); } catch { detail = row.detail; }
    const payload: WebhookEvent = {
      id: row.id, event, entity: row.entity, recordId: row.record_id, action: named.action, actorId: row.actor_id, at: Number(row.at),
      detail, data: named.action === 'delete' || named.action === 'purge' ? null : snapshotOf(row.entity, row.record_id),
      ...(named.transition ? { transition: named.transition } : {}),
    };
    const body = JSON.stringify(payload);
    for (const target of targets) {
      insert.run(randomUUID(), row.id, target.id, event, body, now, now, now);
      queued += 1;
    }
  }
  domainDatabase.prepare('UPDATE manus_webhook_cursor SET audit_rowid = ? WHERE id = 1').run(rows[rows.length - 1].rowid);
  return { scanned: rows.length, queued };
}

// —— 投递 ————————————————————————————————————————————————————————————————————

async function notifyAdministratorsOfPause(webhook: WebhookRow): Promise<void> {
  const title = `Webhook paused: ${webhook.name}`;
  const body = `${webhook.url} failed ${WEBHOOK_PAUSE_AFTER_FAILURES} times in a row and was paused. Fix the endpoint, then save the subscription to resume it.`;
  try {
    // 可选依赖:通知与账号表由别的工作流提供;不在时只记日志。说明符放变量里,类型检查不追它。
    const notificationsModule = './notifications';
    const notifications = await import(/* @vite-ignore */ notificationsModule) as { notify?: (input: { accountId: string; title: string; body: string; link?: string }) => unknown };
    if (typeof notifications.notify !== 'function') throw new Error('notify() is not exported');
    let recipients: string[] = [];
    try {
      const usersModule = './users';
      const users = await import(/* @vite-ignore */ usersModule) as { listAccounts?: () => { id: string; role: string }[] };
      const { isAdministrator } = await import('./administration');
      recipients = (users.listAccounts?.() ?? []).filter(account => isAdministrator(account)).map(account => account.id);
    } catch { /* 没有账号表就通知创建人 */ }
    if (recipients.length === 0) recipients = [webhook.created_by];
    for (const accountId of recipients) await notifications.notify({ accountId, title, body, link: '/settings' });
  } catch {
    console.warn(`[webhooks] ${title} — ${body}`);
  }
}

async function post(row: WebhookRow, delivery: DeliveryRow, now: number): Promise<{ ok: boolean; status: number | null; summary: string }> {
  const secret = decryptSecret(row.secret_ciphertext);
  if (secret === null) return { ok: false, status: null, summary: 'The stored secret cannot be decrypted; re-enter it' };
  const timestamp = now;
  const headers = {
    'Content-Type': 'application/json; charset=utf-8',
    'User-Agent': 'manus-webhook/1',
    'X-Webhook-Id': row.id,
    'X-Event-Id': delivery.event_id,
    'X-Event': delivery.event,
    'X-Timestamp': String(timestamp),
    'X-Signature': signWebhookBody(secret, timestamp, delivery.payload),
  };
  const transport: WebhookTransport = transportOverride ?? (async (url, init) => {
    const response = await fetch(url, init);
    return { status: response.status, text: () => response.text() };
  });
  const controller = typeof AbortController === 'function' ? new AbortController() : null;
  const timer = controller ? setTimeout(() => controller.abort(), REQUEST_TIMEOUT_MS) : null;
  try {
    const response = await transport(row.url, { method: 'POST', headers, body: delivery.payload, ...(controller ? { signal: controller.signal } : {}) });
    const text = await response.text().catch(() => '');
    const summary = text.slice(0, SUMMARY_LENGTH);
    return { ok: response.status >= 200 && response.status < 300, status: response.status, summary };
  } catch (error) {
    return { ok: false, status: null, summary: (error instanceof Error ? error.message : String(error)).slice(0, SUMMARY_LENGTH) };
  } finally {
    if (timer) clearTimeout(timer);
  }
}

async function attempt(delivery: DeliveryRow, now: number): Promise<DeliveryView> {
  const webhook = webhookRow(delivery.webhook_id);
  const update = domainDatabase.prepare('UPDATE manus_webhook_deliveries SET status = ?, attempts = ?, next_at = ?, response_status = ?, response_summary = ?, updated_at = ? WHERE id = ?');
  if (!webhook) {
    update.run('failed', delivery.attempts, null, null, 'The subscription no longer exists', now, delivery.id);
    return toDelivery(domainDatabase.prepare('SELECT * FROM manus_webhook_deliveries WHERE id = ?').get(delivery.id) as DeliveryRow);
  }
  const result = await post(webhook, delivery, now);
  const attempts = delivery.attempts + 1;
  if (result.ok) {
    update.run('delivered', attempts, null, result.status, result.summary, now, delivery.id);
    domainDatabase.prepare('UPDATE manus_webhooks SET failures = 0 WHERE id = ?').run(webhook.id);
  } else {
    const exhausted = attempts >= WEBHOOK_MAX_ATTEMPTS;
    const nextAt = exhausted ? null : now + WEBHOOK_BACKOFF_MS[attempts - 1];
    update.run(exhausted ? 'failed' : 'pending', attempts, nextAt, result.status, result.summary, now, delivery.id);
    const failures = webhook.failures + 1;
    const pause = failures >= WEBHOOK_PAUSE_AFTER_FAILURES && webhook.paused === 0;
    domainDatabase.prepare('UPDATE manus_webhooks SET failures = ?, paused = ? WHERE id = ?').run(failures, pause ? 1 : webhook.paused, webhook.id);
    if (pause) await notifyAdministratorsOfPause({ ...webhook, failures });
  }
  return toDelivery(domainDatabase.prepare('SELECT * FROM manus_webhook_deliveries WHERE id = ?').get(delivery.id) as DeliveryRow);
}

/** 把到期的(含重试到期的)投递发一遍。暂停/停用的订阅的投递留在队列里不动。 */
export async function deliverDueWebhooks(now = Date.now()): Promise<{ attempted: number; delivered: number; retrying: number; failed: number }> {
  const due = domainDatabase.prepare(`
    SELECT d.* FROM manus_webhook_deliveries d JOIN manus_webhooks w ON w.id = d.webhook_id
    WHERE d.status = 'pending' AND d.next_at IS NOT NULL AND d.next_at <= ? AND w.enabled = 1 AND w.paused = 0
    ORDER BY d.next_at ASC, d.created_at ASC LIMIT ?
  `).all(now, DELIVER_BATCH) as DeliveryRow[];
  const outcome = { attempted: 0, delivered: 0, retrying: 0, failed: 0 };
  for (const delivery of due) {
    outcome.attempted += 1;
    const result = await attempt(delivery, now);
    if (result.status === 'delivered') outcome.delivered += 1;
    else if (result.status === 'failed') outcome.failed += 1;
    else outcome.retrying += 1;
  }
  return outcome;
}

let sweeping: Promise<{ scanned: number; queued: number; attempted: number; delivered: number; retrying: number; failed: number }> | null = null;

/** 一趟:先扫审计,再发到期的。定时器、手动触发、测试共用一个在途操作。 */
export function sweepWebhooks(now = Date.now()) {
  if (sweeping) return sweeping;
  const scanned = scanAuditForWebhookEvents(now);
  sweeping = deliverDueWebhooks(now).then(delivered => ({ ...scanned, ...delivered })).finally(() => { sweeping = null; });
  return sweeping;
}

// —— 管理员过程用的几样 ————————————————————————————————————————————————————————

/** 「测试投递」:发一条 ping,立刻投,回投递结果。走同一条签名与记录路径,所以日志里也看得到。 */
export async function testWebhook(id: string, now = Date.now()): Promise<DeliveryView> {
  const webhook = webhookRow(id);
  if (!webhook) throw new Error('No such webhook');
  const deliveryId = randomUUID();
  const payload = JSON.stringify({ id: deliveryId, event: 'ping', at: now, webhookId: id, message: 'This is a test delivery' });
  domainDatabase.prepare(`
    INSERT INTO manus_webhook_deliveries (id, event_id, webhook_id, event, payload, status, attempts, next_at, response_status, response_summary, created_at, updated_at)
    VALUES (?, ?, ?, 'ping', ?, 'pending', 0, ?, NULL, NULL, ?, ?)
  `).run(deliveryId, deliveryId, id, payload, now, now, now);
  const row = domainDatabase.prepare('SELECT * FROM manus_webhook_deliveries WHERE id = ?').get(deliveryId) as DeliveryRow;
  return attempt(row, now);
}

/** 投递日志,新的在前;`cursor` 是上一页最后一条的 `createdAt:id`。 */
export function listWebhookDeliveries(input: { webhookId?: string; status?: DeliveryStatus; cursor?: string; limit?: number } = {}): { deliveries: DeliveryView[]; nextCursor: string | null } {
  const limit = Math.max(1, Math.min(100, Math.floor(input.limit ?? 30)));
  const where: string[] = [];
  const values: unknown[] = [];
  if (input.webhookId) { where.push('webhook_id = ?'); values.push(input.webhookId); }
  if (input.status) { where.push('status = ?'); values.push(input.status); }
  if (input.cursor) {
    const separator = input.cursor.indexOf(':');
    const createdAt = Number(input.cursor.slice(0, separator));
    const id = input.cursor.slice(separator + 1);
    if (Number.isFinite(createdAt) && id) { where.push('(created_at < ? OR (created_at = ? AND id < ?))'); values.push(createdAt, createdAt, id); }
  }
  const rows = domainDatabase.prepare(`SELECT * FROM manus_webhook_deliveries ${where.length ? `WHERE ${where.join(' AND ')}` : ''} ORDER BY created_at DESC, id DESC LIMIT ?`).all(...values, limit + 1) as DeliveryRow[];
  const page = rows.slice(0, limit);
  const last = page[page.length - 1];
  return { deliveries: page.map(toDelivery), nextCursor: rows.length > limit && last ? `${last.created_at}:${last.id}` : null };
}

export function webhookDeliveryById(id: string): DeliveryView | null {
  const row = domainDatabase.prepare('SELECT * FROM manus_webhook_deliveries WHERE id = ?').get(id) as DeliveryRow | undefined;
  return row ? toDelivery(row) : null;
}

/** 重放:同一份 payload、同一个事件 id 再排一条新投递,立刻发。原记录不动,日志里两条都在。 */
export async function replayWebhookDelivery(id: string, now = Date.now()): Promise<DeliveryView> {
  const original = domainDatabase.prepare('SELECT * FROM manus_webhook_deliveries WHERE id = ?').get(id) as DeliveryRow | undefined;
  if (!original) throw new Error('No such delivery');
  const replayId = randomUUID();
  domainDatabase.prepare(`
    INSERT INTO manus_webhook_deliveries (id, event_id, webhook_id, event, payload, status, attempts, next_at, response_status, response_summary, created_at, updated_at)
    VALUES (?, ?, ?, ?, ?, 'pending', 0, ?, NULL, NULL, ?, ?)
  `).run(replayId, original.event_id, original.webhook_id, original.event, original.payload, now, now, now);
  const row = domainDatabase.prepare('SELECT * FROM manus_webhook_deliveries WHERE id = ?').get(replayId) as DeliveryRow;
  return attempt(row, now);
}

// —— 定时器 ————————————————————————————————————————————————————————————————————
//
// 和 `outbox-sweep.ts` 同一个理由:进程内的 interval,不挂在平台调度上;测试里不起;
// `unref` 让它不拖住退出。30 秒 —— 事件到订阅方的延迟上限,不决定发几条。
const SWEEP_MS = Number(process.env.MANUS_WEBHOOK_SWEEP_MS) > 0 ? Number(process.env.MANUS_WEBHOOK_SWEEP_MS) : 30_000;
let timer: ReturnType<typeof setInterval> | null = null;

export function registerWebhookSweep(): ReturnType<typeof setInterval> | null {
  if (timer || process.env.VITEST || process.env.NODE_ENV === 'test') return null;
  if (process.env.MANUS_WEBHOOK_SWEEP === '0') return null;
  timer = setInterval(() => {
    void sweepWebhooks().catch(error => {
      console.warn('[webhooks] sweep failed', error instanceof Error ? error.message : error);
    });
  }, SWEEP_MS);
  timer.unref?.();
  return timer;
}

export function stopWebhookSweep(): void {
  if (timer) clearInterval(timer);
  timer = null;
}
