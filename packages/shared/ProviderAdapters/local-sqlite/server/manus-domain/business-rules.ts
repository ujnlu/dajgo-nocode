import type { MutationAuthorizationContext } from './mutation-authorization';
import { domainDatabase } from './database';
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

export type RelatedRecord = Readonly<Record<string, unknown> & { id: string }>;

/**
 * Read a related row by either identifier a relation may store: the row id written by a
 * form, or the target entity's primary-field value written by seed data.
 */
export function relatedRecord(
  entity: string,
  reference: unknown,
  primaryField: string,
): RelatedRecord | undefined {
  if (typeof reference !== 'string' || reference === '') return undefined;
  const rows = domainDatabase
    .prepare('SELECT id, data FROM manus_records WHERE entity = ?')
    .all(entity) as readonly { id: string; data: string }[];
  let matchedByPrimary: RelatedRecord | undefined;
  for (const row of rows) {
    // 这个标注不是装饰,它是五份交付 `npm run check` 失败的那一行。
    //
    // 少了 `: RelatedRecord`,TS 从这个对象字面量推出来的是 `Readonly<{ id: string }>` ——
    // 把 `Record<string, unknown>` 展开进一个带显式属性的字面量,索引签名会被丢掉。于是下一行
    // 的 `record[primaryField]`(`primaryField` 是 `string`)没有索引签名可用,报
    // `TS7053: Element implicitly has an 'any' type`。
    //
    // 而这个文件是 scaffold 出来的骨架、又是编译器唯一不重写的那一个,所以五份完全不同的产品
    // 的验收报的是**同一个文件的同一行同一列**:`business-rules.ts(61,9)`。五份 D3.1
    // 「交付可复现与配置分离」各扣一刀,加权合计 1.025 —— 一个类型标注。
    //
    // 为什么以前没人发现:仓库自己的测试用剥类型的 loader 跑 `.ts`,不做类型检查;而
    // `stages.mjs` 的 typecheck 阶段判定「错在模板文件而不是作者写的行」时只 `warn`,
    // 不 `fail`。两道网眼刚好错开。
    const record: RelatedRecord = Object.freeze({
      ...JSON.parse(row.data) as Record<string, unknown>,
      id: row.id,
    });
    if (row.id === reference) return record;
    if (record[primaryField] !== reference) continue;
    if (matchedByPrimary) return undefined;
    matchedByPrimary = record;
  }
  return matchedByPrimary;
}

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
  /**
   * The row is about to be removed: authorization has passed, the referential check has
   * not run yet. This is where a rule releases what it created for this row -- an
   * afterCreate that wrote a dependent (the cleaning task a booking spawns, the ledger
   * line a sale opens) leaves a required reference behind, and without this hook every
   * such parent answers 409「还有 N 条记录引用它」forever, with no seam to let go of the
   * rows that never started. Delete or detach the dependents here; leave the ones that
   * did start and the referential check will still name them. Same transaction, so a
   * throw rolls back everything and a refusal thrown here is the answer the client sees.
   */
  beforeRemove?(record: StoredDomainRecord, context: BusinessRuleContext): void;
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
//   export const businessRules: BusinessRules = {
//     beforeCreate(input, context) {
//       if (context.entity !== 'StayJournal') return;
//       const booking = relatedRecord('Reservation', input.reservation, 'reservationCode');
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
export const businessRules: BusinessRules = {};
