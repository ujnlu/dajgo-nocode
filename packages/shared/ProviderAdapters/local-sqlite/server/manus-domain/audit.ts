// 审计查询 —— 记录审计(`manus_audit`)与安全审计(`manus_security_audit`)合成一张按时间倒序
// 的表,限管理员,按实体 / 操作 / 操作人 / 时间范围筛,游标翻页,CSV 导出。
//
// 两张表各自的形状不一样(安全审计没有实体也没有 detail,它的「记录」是一个账号标识),这里
// 投成同一种行:`{ id, source, entity, recordId, action, actorId, at, detail }`。安全审计的
// `entity` 固定写 `account`,`recordId` 是标识,`detail` 是 `{}`。
//
// 游标是 `<at>:<id>`,两张表各查 limit+1 再归并 —— 一份产品的审计通常几千行,归并的代价可以
// 忽略,而一条跨表的 UNION 会把两张表的索引都丢掉。
//
// 导出两条路都给:`auditExportCsv` 过程返回文本(客户端自己触发下载,和 tRPC 同一套鉴权);
// `registerAuditRoutes(app)` 提供 `GET /api/audit/export.csv?…`,按 Bearer / 票据头 / cookie
// 里的服务端票据认身份,分页流式写出 —— 给脚本和 curl 用。后者读的是 `eval-session.ts` 的
// 票据表;走 OAuth 的管理员用过程那条路。
//
// 不 import `../_core/*`,不 import `./repository`,不 import `zod`(过程在 `audit-router.ts`;这个文件
// 要能被 `node --test` 直接加载)。
import { domainDatabase } from './database';
import { isAdministrator } from './administration';
import { resolveEvalSession } from './eval-session';

export type AuditSource = 'records' | 'security';

export type AuditEntry = {
  id: string;
  source: AuditSource;
  entity: string;
  recordId: string;
  action: string;
  actorId: string;
  at: number;
  /** 原始 JSON 文本;列表里不展开,导出时原样放一列。 */
  detail: string;
};

export type AuditFilter = {
  source?: AuditSource | 'all';
  entity?: string;
  action?: string;
  actorId?: string;
  /** 毫秒时间戳,闭区间。 */
  from?: number;
  to?: number;
  cursor?: string;
  limit?: number;
};

export type AuditPage = { items: AuditEntry[]; nextCursor: string | null };

// `credential-store.ts` 只在声明了评测账号时才建这张表;没有它就当空表。
function securityTableExists(): boolean {
  return Boolean(domainDatabase.prepare("SELECT name FROM sqlite_master WHERE type = 'table' AND name = 'manus_security_audit'").get());
}

function parseCursor(cursor: string | undefined): { at: number; id: string } | null {
  if (!cursor) return null;
  const at = Number(cursor.slice(0, cursor.indexOf(':')));
  const id = cursor.slice(cursor.indexOf(':') + 1);
  return Number.isFinite(at) && id ? { at, id } : null;
}

function normalize(filter: AuditFilter) {
  const text = (value: unknown) => (typeof value === 'string' && value.trim() ? value.trim() : null);
  return {
    source: filter.source ?? 'all',
    entity: text(filter.entity),
    action: text(filter.action),
    actorId: text(filter.actorId),
    from: typeof filter.from === 'number' && Number.isFinite(filter.from) ? filter.from : null,
    to: typeof filter.to === 'number' && Number.isFinite(filter.to) ? filter.to : null,
    cursor: parseCursor(filter.cursor),
    limit: Math.max(1, Math.min(filter.limit ?? 50, 500)),
  };
}

type Normalized = ReturnType<typeof normalize>;

function recordRows(filter: Normalized, take: number): AuditEntry[] {
  if (filter.source === 'security') return [];
  const rows = domainDatabase.prepare(`SELECT id, entity, record_id, action, actor_id, at, detail FROM manus_audit
    WHERE (? IS NULL OR entity = ?)
      AND (? IS NULL OR action LIKE ?)
      AND (? IS NULL OR actor_id = ?)
      AND (? IS NULL OR at >= ?)
      AND (? IS NULL OR at <= ?)
      AND (? IS NULL OR at < ? OR (at = ? AND id < ?))
    ORDER BY at DESC, id DESC LIMIT ?`)
    .all(filter.entity, filter.entity, filter.action, filter.action === null ? null : `${filter.action}%`, filter.actorId, filter.actorId,
      filter.from, filter.from, filter.to, filter.to,
      filter.cursor?.at ?? null, filter.cursor?.at ?? 0, filter.cursor?.at ?? 0, filter.cursor?.id ?? '', take) as
    { id: string; entity: string; record_id: string; action: string; actor_id: string; at: number; detail: string }[];
  return rows.map(row => ({ id: row.id, source: 'records', entity: row.entity, recordId: row.record_id, action: row.action, actorId: row.actor_id, at: Number(row.at), detail: row.detail ?? '{}' }));
}

function securityRows(filter: Normalized, take: number): AuditEntry[] {
  if (filter.source === 'records' || !securityTableExists()) return [];
  if (filter.entity && filter.entity !== 'account') return [];
  const rows = domainDatabase.prepare(`SELECT id, identifier, action, actor_id, at FROM manus_security_audit
    WHERE (? IS NULL OR action LIKE ?)
      AND (? IS NULL OR actor_id = ?)
      AND (? IS NULL OR at >= ?)
      AND (? IS NULL OR at <= ?)
      AND (? IS NULL OR at < ? OR (at = ? AND id < ?))
    ORDER BY at DESC, id DESC LIMIT ?`)
    .all(filter.action, filter.action === null ? null : `${filter.action}%`, filter.actorId, filter.actorId,
      filter.from, filter.from, filter.to, filter.to,
      filter.cursor?.at ?? null, filter.cursor?.at ?? 0, filter.cursor?.at ?? 0, filter.cursor?.id ?? '', take) as
    { id: string; identifier: string; action: string; actor_id: string; at: number }[];
  return rows.map(row => ({ id: row.id, source: 'security', entity: 'account', recordId: row.identifier, action: row.action, actorId: row.actor_id, at: Number(row.at), detail: '{}' }));
}

/** 一页审计,两张表归并后按时间倒序。 */
export function queryAudit(filter: AuditFilter = {}): AuditPage {
  const normalized = normalize(filter);
  const take = normalized.limit + 1;
  const merged = [...recordRows(normalized, take), ...securityRows(normalized, take)]
    .sort((left, right) => right.at - left.at || (right.id < left.id ? -1 : right.id > left.id ? 1 : 0));
  const items = merged.slice(0, normalized.limit);
  const last = items[items.length - 1];
  return { items, nextCursor: merged.length > normalized.limit && last ? `${last.at}:${last.id}` : null };
}

/** 筛选栏的选项:出现过的实体、操作、操作人。 */
export function auditFacets(): { entities: string[]; actions: string[]; actors: string[] } {
  const column = (sql: string) => (domainDatabase.prepare(sql).all() as { v: string }[]).map(row => String(row.v));
  const entities = column('SELECT DISTINCT entity AS v FROM manus_audit ORDER BY entity LIMIT 200');
  const actions = new Set(column('SELECT DISTINCT action AS v FROM manus_audit ORDER BY action LIMIT 200').map(action => action.replace(/:.*$/u, '')));
  const actors = new Set(column('SELECT DISTINCT actor_id AS v FROM manus_audit ORDER BY actor_id LIMIT 200'));
  if (securityTableExists()) {
    entities.push('account');
    for (const action of column('SELECT DISTINCT action AS v FROM manus_security_audit ORDER BY action LIMIT 100')) actions.add(action);
    for (const actor of column('SELECT DISTINCT actor_id AS v FROM manus_security_audit ORDER BY actor_id LIMIT 100')) actors.add(actor);
  }
  return { entities: [...new Set(entities)], actions: [...actions].sort(), actors: [...actors].sort() };
}

/* ----------------------------------------------------------------- csv */

export const CSV_HEADER = ['id', 'source', 'entity', 'record_id', 'action', 'actor_id', 'at', 'at_iso', 'detail'] as const;

function csvCell(value: unknown): string {
  const text = value === null || value === undefined ? '' : String(value);
  // 以 = + - @ 开头的格子在电子表格里会被当公式执行;前面垫一个撇号。
  const safe = /^[=+\-@\t\r]/u.test(text) ? `'${text}` : text;
  return /[",\r\n]/u.test(safe) ? `"${safe.replace(/"/gu, '""')}"` : safe;
}

export function csvLine(entry: AuditEntry): string {
  return [entry.id, entry.source, entry.entity, entry.recordId, entry.action, entry.actorId, entry.at, new Date(entry.at).toISOString(), entry.detail]
    .map(csvCell).join(',') + '\r\n';
}

const EXPORT_MAX_ROWS = 10_000;

/** 整份导出成一段文本(带 BOM,Excel 认 UTF-8)。最多一万行。 */
export function exportAuditCsv(filter: AuditFilter = {}): { text: string; rows: number; truncated: boolean } {
  let text = '﻿' + CSV_HEADER.join(',') + '\r\n';
  let rows = 0;
  let cursor: string | undefined = filter.cursor;
  while (rows < EXPORT_MAX_ROWS) {
    const page: AuditPage = queryAudit({ ...filter, cursor, limit: Math.min(500, EXPORT_MAX_ROWS - rows) });
    for (const entry of page.items) { text += csvLine(entry); rows += 1; }
    if (!page.nextCursor) return { text, rows, truncated: false };
    cursor = page.nextCursor;
  }
  return { text, rows, truncated: true };
}

/* --------------------------------------------------------------- route */

type RouteRequest = { headers: Record<string, string | string[] | undefined>; query: Record<string, unknown> };
type RouteResponse = { status(code: number): RouteResponse; setHeader(name: string, value: string): unknown; write(chunk: string): unknown; end(chunk?: string): unknown; json(body: unknown): unknown };

/** 请求里的服务端票据:Bearer、`x-manus-test-persona` 头、`manus_eval_session` cookie,依此顺序。 */
export function ticketFrom(headers: RouteRequest['headers']): string | null {
  const authorization = headers.authorization;
  const bearer = /^Bearer\s+(\S+)$/iu.exec(Array.isArray(authorization) ? authorization[0] ?? '' : authorization ?? '')?.[1];
  if (bearer) return bearer;
  const persona = headers['x-manus-test-persona'];
  const explicit = Array.isArray(persona) ? persona[0] : persona;
  if (explicit) return explicit;
  const cookieHeader = headers.cookie;
  const cookieText = Array.isArray(cookieHeader) ? cookieHeader.join(';') : String(cookieHeader ?? '');
  const cookie = cookieText.split(';').map(part => part.trim()).find(part => part.startsWith('manus_eval_session='))?.slice('manus_eval_session='.length);
  if (!cookie) return null;
  try { return decodeURIComponent(cookie); } catch { return null; }
}

function filterFromQuery(query: Record<string, unknown>): AuditFilter {
  const text = (key: string) => (typeof query[key] === 'string' && (query[key] as string).trim() ? (query[key] as string).trim() : undefined);
  const number = (key: string) => { const value = Number(text(key)); return Number.isFinite(value) ? value : undefined; };
  const source = text('source');
  return {
    source: source === 'records' || source === 'security' ? source : 'all',
    entity: text('entity'), action: text('action'), actorId: text('actorId'),
    from: number('from'), to: number('to'),
  };
}

/** `GET /api/audit/export.csv?entity=&action=&actorId=&from=&to=&source=` —— 管理员票据,流式写出。 */
export function registerAuditRoutes(app: { get(path: string, handler: (req: RouteRequest, res: RouteResponse) => void): unknown }): void {
  app.get('/api/audit/export.csv', (req, res) => {
    const ticket = ticketFrom(req.headers);
    const actor = ticket ? resolveEvalSession(ticket, { touch: false }) : null;
    if (!actor) { res.status(401).json({ error: 'Sign in with a server-issued session to export the audit log' }); return; }
    if (!isAdministrator(actor)) { res.status(403).json({ error: 'Only an administrator may export the audit log' }); return; }
    res.status(200);
    res.setHeader('Content-Type', 'text/csv; charset=utf-8');
    res.setHeader('Content-Disposition', `attachment; filename="audit-${new Date().toISOString().slice(0, 10)}.csv"`);
    res.setHeader('Cache-Control', 'no-store');
    res.write('﻿' + CSV_HEADER.join(',') + '\r\n');
    const filter = filterFromQuery(req.query ?? {});
    let cursor: string | undefined;
    let rows = 0;
    while (rows < EXPORT_MAX_ROWS) {
      const page = queryAudit({ ...filter, cursor, limit: 500 });
      for (const entry of page.items) { res.write(csvLine(entry)); rows += 1; }
      if (!page.nextCursor) break;
      cursor = page.nextCursor;
    }
    res.end();
  });
}
