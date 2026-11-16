import type { MutationAuthorizationContext } from './mutation-authorization';
// The rules this business has that no contract can state -- and the one file in
// `server/manus-domain/` the compiler never rewrites.
//
// Everything else in this directory is copied out of the provider adapter on every
// `scaffold`, `force: true`, so an edit there is not overwritten so much as deleted.
// A real run learned that the expensive way: it wrote ~200 lines of a barbershop's own
// rules -- overlapping-appointment refusal, marking a slot reserved when it is booked and
// free again when the booking is cancelled, opening a profile for a new account -- into
// `repository.ts`, and then had to `cp` the file to /tmp and back around each of the two
// rebuilds that followed. Every static gate passed either way; the rules would have been
// gone on the next scaffold with nothing reporting their absence.
//
// So the rules live here and `repository.ts` calls them. That split is what lets both
// halves keep moving: the compiler goes on shipping fixes to `repository.ts` (permission
// scopes, version conflicts, the audit trail), and this file stays yours.
//
// What belongs here is what the contract cannot say: a refusal that has to read other
// rows (does this appointment overlap another one for the same barber), a value derived
// from a related record (the end time is the slot's start plus the service's duration), a
// side effect on a *different* record (the slot this booking consumes). What does not
// belong here is anything the payload can already declare -- permissions, state machines,
// assignment rules, `generatedOnCreate`, workflow steps. A rule written here is invisible
// to `verify`, so a rule the contract could have carried is one the gates stopped seeing.
//
// Refuse by throwing `DomainRepositoryError`; the code chooses the HTTP status the client
// sees -- `CONFLICT` for a double booking (409), `FORBIDDEN` for an authority the roles
// grant too broadly (403), `BAD_REQUEST` for values that do not fit each other (400).
// Anything else thrown here is a 500, which is the honest answer for a bug in a rule.
import { DomainRepositoryError } from './error';
import type { DomainActor, StoredDomainRecord } from './types';

import type { ScheduledJob } from './scheduled-job-types';
export type { ScheduledJob } from './scheduled-job-types';

export { DomainRepositoryError };

/** Which write is running, and against what. `record`/`to` are absent on a create. */
export type BusinessRuleContext = {
  readonly entity: string;
  readonly actor: DomainActor;
  /** The stored row before this write. Absent on create. */
  readonly record?: StoredDomainRecord;
  /** The state being moved to. Present on a transition, a state-moving action or primary-state update. */
  readonly to?: string;
  /** Normalized candidate values for this transition; record remains the stored row. */
  readonly values?: Readonly<Record<string, unknown>>;
};

type Values = Record<string, unknown>;

export type BusinessRules = {
  /** Optional restricted system maintenance; ordinary products schedule nothing. */
  readonly scheduledJobs?: readonly ScheduledJob[];
  authorizeMutation?(context: MutationAuthorizationContext): boolean;
  /**
   * The values a create will be prepared from. Return a replacement to derive fields the
   * client did not send (or must not choose); return nothing to leave them as submitted.
   * Runs after the permission check, so a denied actor never reaches it.
   */
  beforeCreate?(input: Values, context: BusinessRuleContext): Values | void;
  /** The record exists. Side effects on other entities go here; it is re-read afterwards. */
  afterCreate?(record: StoredDomainRecord, context: BusinessRuleContext): void;
  /** Same contract as `beforeCreate`, with `context.record` carrying the stored row. */
  beforeUpdate?(input: Values, context: BusinessRuleContext): Values | void;
  /**
   * Ordinary update is persisted; context.record is the old row, record is the new row.
   * Runs before transitioned-record workflows. Synchronous only: throwing rolls back
   * the write and same-database effects. Does not cover internal action/transition writes.
   */
  afterUpdate?(record: StoredDomainRecord, context: BusinessRuleContext): undefined;
  /**
   * Ordinary remove succeeded; record and context.record carry the deleted row.
   * Synchronous only, in the same transaction: throwing rolls back deletion and effects.
   * Queue external work in the database; never start asynchronous work in either hook.
   */
  afterRemove?(record: StoredDomainRecord, context: BusinessRuleContext): undefined;
  /** After a successful deletion, inside the same transaction. */
  afterDelete?(record: StoredDomainRecord, context: BusinessRuleContext): void;
  /**
   * A state move the machine allows and the roles permit. Throw to refuse it for a reason
   * only this business knows. Covers `transition`, a command whose workflow moves
   * the state, and ordinary update of the entity's primary state field.
   */
  beforeTransition?(context: BusinessRuleContext): void;
  /** The move is persisted. Side effects on other records go here. */
  afterTransition?(record: StoredDomainRecord, context: BusinessRuleContext): void;
};

// ── 读另一张表的那一步，唯一正确的写法 ─────────────────────────────────────────
//
// 这个文件的开头说它的主要用途是「a refusal that has to read other rows」，而做这件事
// 有一个会静默失败的坑，实测踩过：**一个关系字段存的值有两种形状**。
//
//   - 种子数据写的是目标的 `primaryField`（`"RES-0004"`）
//   - 表单的关系下拉写的是目标的行 id（`"initial-reservation-4"`）
//
// 只按 id 查的 `WHERE entity = ? AND id = ?` 因此**查不到大约一半的真实记录**，而且
// 失败的方向是 fail-closed：查不到 → 当成「关联行不存在」→ 拒绝这次写入。它读起来
// 完全像规则在正常工作，直到有人走到测试没覆盖的那条路径。
//
// `repository.ts` 自己从不写单键版本 —— 它每一处关系解析都是
// `row.id === reference || row[primaryField] === reference`。手写规则必须照抄这个惯例。
//
// 可照抄的写法：
//
//   import { domainDatabase } from './database';
//
//   function relatedRow(entity: string, reference: unknown, primaryField: string) {
//     if (typeof reference !== 'string' || reference === '') return null;
//     const rows = domainDatabase
//       .prepare('SELECT id, data FROM manus_records WHERE entity = ?')
//       .all(entity) as readonly { id: string; data: string }[];
//     for (const row of rows) {
//       const data = JSON.parse(row.data) as Record<string, unknown>;
//       // 两个键都认。少认一个,这条规则就会对一半的记录悄悄拒绝。
//       if (row.id === reference || data[primaryField] === reference) return { id: row.id, ...data };
//     }
//     return null;
//   }
//
//   export const businessRules: BusinessRules = {
//     beforeCreate(input, context) {
//       if (context.entity !== 'StayJournal') return;
//       const booking = relatedRow('Reservation', input.reservation, 'reservationCode');
//       // 查不到就说清楚是哪一条查不到 —— 一句 `throw` 而没有引用值,
//       // 读日志的人无法分辨「指错了」和「这条规则本身坏了」。
//       if (!booking) throw new DomainRepositoryError('BAD_REQUEST',
//         `找不到预订 ${String(input.reservation)}`);
//       if (booking.status === '已取消') throw new DomainRepositoryError('BAD_REQUEST',
//         '已取消的预订不能再写入住记录');
//     },
//   };
//
// ──────────────────────────────────────────────────────────────────────────────

// Empty, and an empty product is the correct default: a generated app with no rule of its
// own behaves exactly as it did before this seam existed. Fill in only the hooks you need.
// ── QrCard 自己的两条规则：契约说不出来的那一半 ──────────────────────────────
// 1. 名片上的传真与网站取自公司设置（settings 表 = Company），保存时带出。
// 2. 主题回退：卡片未指定主题时，用所属公司「启用」的主题；没有则记为员工主题/默认主题。
import { domainDatabase } from './database';
type Row = Record<string, unknown> & { id: string };
function rowsOf(entity: string): Row[] {
  const rows = domainDatabase.prepare('SELECT id, data FROM manus_records WHERE entity = ?').all(entity) as readonly { id: string; data: string }[];
  return rows.map(row => ({ ...(JSON.parse(row.data) as Record<string, unknown>), id: row.id }));
}
function relatedRow(entity: string, reference: unknown, primaryField: string): Row | null {
  if (typeof reference !== 'string' || reference === '') return null;
  for (const row of rowsOf(entity)) if (row.id === reference || row[primaryField] === reference) return row;
  return null;
}
function cardDerivations(merged: Values): Values {
  const next: Values = {};
  const company = relatedRow('Company', merged.company, 'name');
  if (company) {
    if (merged.fax === undefined || merged.fax === null || merged.fax === '') next.fax = company.companyFax ?? null;
    if (merged.website === undefined || merged.website === null || merged.website === '') next.website = company.website ?? null;
    if (merged.companyPhone === undefined || merged.companyPhone === null || merged.companyPhone === '') next.companyPhone = company.companyPhone ?? null;
  }
  const chosen = relatedRow('CompanyTheme', merged.theme, 'name');
  if (chosen) { next.themeSource = '公司主题'; return next; }
  const active = company ? rowsOf('CompanyTheme').find(row => (row.company === company.id || row.company === company.name) && row.status === '启用') : null;
  if (active) { next.theme = active.id; next.themeSource = '公司主题'; }
  else next.themeSource = merged.themeSource === '员工主题' ? '员工主题' : '默认主题';
  return next;
}
export const businessRules: BusinessRules = {
  beforeCreate(input, context) { if (context.entity === 'EmployeeCard') return { ...input, ...cardDerivations(input) }; },
  beforeUpdate(input, context) { if (context.entity === 'EmployeeCard') return { ...input, ...cardDerivations({ ...(context.record ?? {}), ...input }) }; },
};

