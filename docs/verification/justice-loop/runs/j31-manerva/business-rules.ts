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
import { domainDatabase } from './database';

// 一个关系字段存的值有两种形状 —— 种子写目标的 `primaryField`，表单的下拉写目标的行 id。
// 只按一个键查会对大约一半的真实记录静默拒绝，所以两个都认（本文件上面那段注释的写法）。
function relatedRow(entity: string, reference: unknown, primaryField: string) {
  if (typeof reference !== 'string' || reference === '') return null;
  const rows = domainDatabase
    .prepare('SELECT id, data FROM manus_records WHERE entity = ?')
    .all(entity) as readonly { id: string; data: string }[];
  for (const row of rows) {
    const data = JSON.parse(row.data) as Record<string, unknown>;
    if (row.id === reference || data[primaryField] === reference) {
      return { id: row.id, ...data } as { id: string } & Record<string, unknown>;
    }
  }
  return null;
}

function rowsOf(entity: string) {
  const rows = domainDatabase
    .prepare('SELECT id, data FROM manus_records WHERE entity = ?')
    .all(entity) as readonly { id: string; data: string }[];
  return rows.map(row => ({
    id: row.id, ...(JSON.parse(row.data) as Record<string, unknown>),
  }) as { id: string } & Record<string, unknown>);
}

const money = (value: unknown) => Number(value ?? 0) || 0;

/** 「项目代码格式：最多4位数字，自动生成，唯一性」—— 三件事，一处回答。 */
export function nextProjectCode(existing: readonly string[]): string {
  const used = new Set(existing.map(code => Number(code)).filter(Number.isFinite));
  for (let candidate = 1; candidate <= 9999; candidate += 1) {
    if (!used.has(candidate)) return String(candidate).padStart(4, '0');
  }
  throw new DomainRepositoryError('CONFLICT', '项目代码已用尽（最多 4 位数字）');
}

/** 「防超付」—— 这一次付款加上已付，不能越过发票金额。 */
export function overpayment(invoiceAmount: number, alreadyPaid: number, paying: number) {
  const after = alreadyPaid + paying;
  return after > invoiceAmount + 0.005
    ? { refused: true as const, after, over: Number((after - invoiceAmount).toFixed(2)) }
    : { refused: false as const, after, over: 0 };
}

export const businessRules: BusinessRules = {
  beforeCreate(input, context) {
    // 项目代码：最多 4 位数字、自动生成、唯一。客户端送什么都不算数 —— 它是产品发的号。
    if (context.entity === 'Project') {
      const codes = rowsOf('Project').map(row => String(row.code ?? ''));
      const given = String(input.code ?? '').trim();
      if (given && !/^\d{1,4}$/u.test(given)) {
        throw new DomainRepositoryError('BAD_REQUEST', `项目代码只能是最多 4 位数字，收到「${given}」`);
      }
      if (given && codes.includes(given)) {
        throw new DomainRepositoryError('CONFLICT', `项目代码 ${given} 已被占用`);
      }
      return { ...input, code: given || nextProjectCode(codes) };
    }

    // 防超付：付款箱不接受把发票付过头的那一笔。
    if (context.entity === 'Payment') {
      const invoice = relatedRow('Invoice', input.invoice, 'number');
      if (!invoice) {
        throw new DomainRepositoryError('BAD_REQUEST', `找不到发票 ${String(input.invoice)}`);
      }
      const paid = rowsOf('Payment')
        .filter(row => row.invoice === input.invoice)
        .reduce((sum, row) => sum + money(row.amount), 0);
      const verdict = overpayment(money(invoice.amount), paid, money(input.amount));
      if (verdict.refused) {
        throw new DomainRepositoryError('BAD_REQUEST',
          `发票 ${String(invoice.number)} 金额 ${money(invoice.amount)}，已付 ${paid}，这一笔会超付 ${verdict.over}`);
      }
    }

    // 锁定的 BOQ 行只能经变更单改动 —— 变更单自己写进来的那一步除外。
    if (context.entity === 'ChangeOrder') {
      const item = relatedRow('BoqItem', input.boqItem, 'code');
      if (!item) throw new DomainRepositoryError('BAD_REQUEST', `找不到 BOQ 行 ${String(input.boqItem)}`);
      // 「变更遵循『旧值、新值、差异』三项记录」：差异由产品算，不由提交者填。
      const COLUMN_OF: Record<string, string> = {
        'Quoted quantity': 'quantityQuoted', 'Actual quantity': 'quantityActual',
        'Unit cost': 'unitCost', 'Markup': 'markup',
      };
      const column = COLUMN_OF[String(input.changedField ?? '')] ?? '';
      const oldValue = String(input.oldValue ?? (column ? item[column] : '') ?? '');
      const newValue = String(input.newValue ?? '');
      const before = Number(oldValue);
      const after = Number(newValue);
      const difference = Number.isFinite(before) && Number.isFinite(after)
        ? String(Number((after - before).toFixed(2)))
        : `${oldValue} → ${newValue}`;
      return { ...input, oldValue, newValue, difference };
    }
    return undefined;
  },

  beforeUpdate(input, context) {
    // 「审批后锁定BOQ」：锁上的行，数量与成本只能由变更单搬动。
    if (context.entity === 'BoqItem' && context.record) {
      const stored = context.record as unknown as Record<string, unknown>;
      const locked = stored.locked === true || String(stored.locked) === 'true';
      if (locked) {
        for (const field of ['quantityQuoted', 'unitCost', 'markup'] as const) {
          if (input[field] !== undefined && String(input[field]) !== String(stored[field] ?? '')) {
            throw new DomainRepositoryError('FORBIDDEN',
              `BOQ 行 ${String(stored.code)} 已锁定，${field} 只能经变更单（VO）修改`);
          }
        }
      }
    }
    return undefined;
  },

  afterUpdate(record, context) {
    // 「报价审批后锁定BOQ，报价数量影响成本」：批准一版报价，它所属项目的 BOQ 行随即锁定。
    if (context.entity !== 'Quotation') return undefined;
    const now = record as unknown as Record<string, unknown>;
    const before = context.record as unknown as Record<string, unknown> | undefined;
    const became = String(now.status ?? '');
    if (became !== 'Approved' || String(before?.status ?? '') === 'Approved') return undefined;
    // 「报价唯一批准」：同一项目同时只有一版报价是批准态。
    for (const other of rowsOf('Quotation')) {
      if (other.id === record.id || other.project !== now.project) continue;
      if (String(other.status ?? '') !== 'Approved') continue;
      throw new DomainRepositoryError('CONFLICT',
        `项目 ${String(now.project)} 上的报价 ${String(other.number)} 已是批准态，先撤销它`);
    }
    const lock = domainDatabase.prepare(
      "UPDATE manus_records SET data = json_set(data, '$.locked', json('true')) WHERE entity = 'BoqItem' AND id = ?");
    for (const item of rowsOf('BoqItem')) {
      if (item.project === now.project) lock.run(item.id);
    }
    return undefined;
  },

  afterCreate(record, context) {
    // 「变更单审批后更新BOQ」的前半步：变更单一落，它记的那条 BOQ 行拿到新值。
    // 「审批仅记录，不执行，用户添加证据」—— 所以这里搬的是值，批准与否留在 status 上。
    if (context.entity !== 'ChangeOrder') return;
    const order = record as unknown as Record<string, unknown>;
    // `changedField` 是给人读的闭集（「Quoted quantity」/「Unit cost」），不是列名 ——
    // 按列名去匹配它永远不成立，规则会静默地什么都不做。
    const COLUMN_OF: Record<string, string> = {
      'Quoted quantity': 'quantityQuoted', 'Actual quantity': 'quantityActual',
      'Unit cost': 'unitCost', 'Markup': 'markup',
    };
    const field = COLUMN_OF[String(order.changedField ?? '')] ?? '';
    if (!field) return;
    const item = relatedRow('BoqItem', order.boqItem, 'code');
    if (!item) return;
    const next = Number(order.newValue);
    if (!Number.isFinite(next)) return;
    domainDatabase
      .prepare(`UPDATE manus_records SET data = json_set(data, '$.${field}', ?) WHERE entity = 'BoqItem' AND id = ?`)
      .run(next, item.id);
  },
};
