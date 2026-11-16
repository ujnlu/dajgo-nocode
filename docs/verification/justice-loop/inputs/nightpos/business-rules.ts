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

// ── NightPOS：契约说不出口的营业规则 ────────────────────────────────────────────
//
// 1. 结账金额按门店发生时规则计算（PRD §14.2）：
//    小计 = 明细合计；计费基础 = max(0, 小计 − 折扣) + 加收；
//    税额 = 向下取整(基础 × 税率)；服务费 = 向下取整(基础 × 服务费率)；
//    刷卡手续费 = 向下取整((基础 + 税 + 服务费) × 刷卡费率)，仅在卡支付 > 0 时计；
//    总额 = 基础 + 税 + 服务费 + 手续费；支付分配合计必须等于总额；找零不得为负。
// 2. 开台：桌台必须空闲，开台后置为占用；订单保存门店/桌台/推荐人与费率的发生时快照。
// 3. 结账 / 取消 / 并桌后释放桌台；已结账订单不得再次结账或参与桌台调整。
// 4. 点单提交扣减库存（管理库存的商品），取消订单与明细更正按原商品事实恢复。
// 5. 推荐人佣金按订单发生时比例算，未关联推荐人的订单不计佣金。
// 6. 已确认的工资结算与已支付 / 已作废的账单不可再改金额。

type Row = Record<string, unknown> & { id: string };

function rowsOf(entity: string): Row[] {
  const rows = domainDatabase
    .prepare('SELECT id, data FROM manus_records WHERE entity = ?')
    .all(entity) as readonly { id: string; data: string }[];
  return rows.map(row => ({ ...(JSON.parse(row.data) as Record<string, unknown>), id: row.id }));
}

// 关系字段的值有两种形状：种子写目标的 primaryField，表单写目标的行 id。两个键都认。
function relatedRow(entity: string, reference: unknown, primaryField: string): Row | null {
  if (typeof reference !== 'string' || reference === '') return null;
  for (const row of rowsOf(entity)) {
    if (row.id === reference || row[primaryField] === reference) return row;
  }
  return null;
}

function refersTo(value: unknown, row: Row, primaryField: string): boolean {
  return typeof value === 'string' && (value === row.id || value === row[primaryField]);
}

function patchRow(entity: string, id: string, patch: Record<string, unknown>): void {
  const current = domainDatabase
    .prepare('SELECT data FROM manus_records WHERE entity = ? AND id = ?')
    .get(entity, id) as { data: string } | undefined;
  if (!current) return;
  const data = { ...(JSON.parse(current.data) as Record<string, unknown>), ...patch };
  domainDatabase
    .prepare('UPDATE manus_records SET data = ?, version = version + 1, updated_at = ? WHERE entity = ? AND id = ?')
    .run(JSON.stringify(data), new Date().toISOString(), entity, id);
}

function num(value: unknown): number {
  const parsed = Number(value);
  return Number.isFinite(parsed) ? parsed : 0;
}

/** 一笔订单的明细合计：作废不计，更正后按更正数量计。 */
function lineTotalOf(order: Row): number {
  let total = 0;
  for (const line of rowsOf('OrderLine')) {
    if (!refersTo(line.order, order, 'code')) continue;
    const status = String(line.status ?? '已提交');
    if (status === '已作废') continue;
    const qty = status === '已更正' ? num(line.correctedQty) : num(line.qty);
    total += num(line.unitPrice) * qty;
  }
  return total;
}

/** 结账金额：PRD §14.2 的公式，整数日元，向下取整。 */
function settleCheckout(order: Row, input: Values): Values {
  const subtotal = lineTotalOf(order);
  const discount = num(input.discount ?? order.discount);
  const surcharge = num(input.surcharge ?? order.surcharge);
  const base = Math.max(0, subtotal - discount) + surcharge;
  const tax = Math.floor(base * num(order.taxRate) / 100);
  const serviceFee = Math.floor(base * num(order.serviceRate) / 100);
  const card = num(input.cardPaid ?? order.cardPaid);
  const cardFee = card > 0 ? Math.floor((base + tax + serviceFee) * num(order.cardFeeRate) / 100) : 0;
  const total = base + tax + serviceFee + cardFee;
  const cash = num(input.cashPaid ?? order.cashPaid);
  const credit = num(input.creditPaid ?? order.creditPaid);
  const paid = cash + card + credit;
  if (paid < total) {
    throw new DomainRepositoryError('BAD_REQUEST', `支付分配合计 ${paid} 日元小于应收总额 ${total} 日元，本次结账不成立`);
  }
  const change = paid - total;
  if (card > 0 && change > 0) {
    throw new DomainRepositoryError('BAD_REQUEST', `カード / 挂账不产生找零：应收总额为 ${total} 日元，请把支付分配调整为该金额`);
  }
  const rate = num(order.referrerRate);
  const commission = order.referrer ? Math.floor(base * rate / 100) : 0;
  return { ...input, tax, serviceFee, cardFee, total, changeGiven: change, commission };
}

/** 释放桌台并回到空闲。 */
function releaseTable(order: Row): void {
  const table = relatedRow('DiningTable', order.table, 'name');
  if (table && table.status === '占用') patchRow('DiningTable', table.id, { status: '空闲' });
}

/** 库存流水：按商品与数量记一笔。 */
function moveStock(store: unknown, product: Row, kind: string, qty: number, reference: string, notes: string, actorId: string): void {
  if (product.trackStock !== true || qty === 0) return;
  const now = new Date().toISOString();
  const stamp = now.slice(0, 10).replace(/-/gu, '');
  let max = 0;
  for (const row of rowsOf('StockMovement')) {
    const code = typeof row.code === 'string' ? row.code : '';
    if (code.startsWith(`SM-${stamp}-`)) max = Math.max(max, Number(code.slice(`SM-${stamp}-`.length)) || 0);
  }
  domainDatabase
    .prepare('INSERT INTO manus_records (entity, id, owner_id, tenant_id, version, data, created_at, updated_at) VALUES (?, ?, ?, NULL, 1, ?, ?, ?)')
    .run('StockMovement', `stockmovement-${stamp}-${max + 1}-${Math.random().toString(16).slice(2, 8)}`, actorId,
      JSON.stringify({ code: `SM-${stamp}-${String(max + 1).padStart(4, '0')}`, store, product: product.id, kind, qty, reference, occurredAt: now, notes }), now, now);
}

export const businessRules: BusinessRules = {
  beforeCreate(input, context) {
    if (context.entity === 'Order') {
      // 开台：桌台必须空闲，并把门店与费率的发生时快照写进订单。
      const table = relatedRow('DiningTable', input.table, 'name');
      if (!table) return;
      if (table.status !== '空闲') {
        throw new DomainRepositoryError('CONFLICT', `桌台「${String(table.name)}」当前为${String(table.status)}，不能重复开台`);
      }
      const store = relatedRow('Store', input.store ?? table.store, 'name');
      if (store && store.status !== '营业中') {
        throw new DomainRepositoryError('BAD_REQUEST', `门店「${String(store.name)}」处于${String(store.status)}，不允许新开台`);
      }
      const referrer = relatedRow('Referrer', input.referrer, 'name');
      if (input.referrer && (!referrer || referrer.status !== '有效')) {
        throw new DomainRepositoryError('BAD_REQUEST', '推荐人无效或不属于当前门店允许范围，不能开台');
      }
      return {
        ...input,
        store: store ? store.id : input.store ?? table.store,
        openedAt: input.openedAt ?? new Date().toISOString(),
        status: input.status ?? '营业中',
        taxRate: input.taxRate ?? num(store?.taxRate),
        serviceRate: input.serviceRate ?? num(store?.serviceRate),
        cardFeeRate: input.cardFeeRate ?? num(store?.cardFeeRate),
        referrerName: referrer ? String(referrer.name) : input.referrerName,
        referrerRate: referrer ? num(referrer.commissionRate) : input.referrerRate,
      };
    }
    if (context.entity === 'OrderLine') {
      // 点单：只能落在营业中的订单上，并保存商品名称与单价的发生时快照。
      const order = relatedRow('Order', input.order, 'code');
      if (order && order.status !== '营业中') {
        throw new DomainRepositoryError('BAD_REQUEST', `订单「${String(order.code)}」已${String(order.status)}，不能再点单`);
      }
      const product = relatedRow('Product', input.product, 'name');
      if (product && product.status !== '在售') {
        throw new DomainRepositoryError('BAD_REQUEST', `商品「${String(product.name)}」已停用，不在可售目录中`);
      }
      const share = input.sharePercent === undefined ? undefined : num(input.sharePercent);
      if (share !== undefined && (share <= 0 || share > 100)) {
        throw new DomainRepositoryError('BAD_REQUEST', '销售归属比例必须在 1 到 100 之间');
      }
      return {
        ...input,
        productName: input.productName ?? (product ? String(product.name) : undefined),
        unitPrice: input.unitPrice ?? num(product?.price),
        submittedAt: input.submittedAt ?? new Date().toISOString(),
      };
    }
    return;
  },

  beforeUpdate(input, context) {
    const current = context.record as unknown as Row | undefined;
    if (context.entity === 'Payroll' && current?.status === '已确认') {
      const touched = ['baseWage', 'salesCommission', 'nominationBonus', 'drinkBack', 'hoursWorked'].some(key => input[key] !== undefined && num(input[key]) !== num(current[key]));
      if (touched) throw new DomainRepositoryError('CONFLICT', '已确认的工资结算不得因后续修改而改变');
    }
    if (context.entity === 'MerchantBill' && (current?.status === '已支付' || current?.status === '已作废')) {
      if (input.amount !== undefined && num(input.amount) !== num(current.amount)) {
        throw new DomainRepositoryError('CONFLICT', '已支付或已作废的账单金额不得修改');
      }
    }
    if (context.entity === 'Order' && current?.status === '已结账' && input.status === undefined) {
      const touched = ['discount', 'surcharge', 'cashPaid', 'cardPaid', 'creditPaid'].some(key => input[key] !== undefined && num(input[key]) !== num(current[key]));
      if (touched) throw new DomainRepositoryError('CONFLICT', '已结账订单的金额与支付不得再修改');
    }
    return;
  },

  afterCreate(record, context) {
    if (context.entity === 'Order') {
      const table = relatedRow('DiningTable', record.table, 'name');
      if (table) patchRow('DiningTable', table.id, { status: '占用' });
    }
    if (context.entity === 'OrderLine') {
      const product = relatedRow('Product', record.product, 'name');
      const order = relatedRow('Order', record.order, 'code');
      if (product && order) {
        moveStock(order.store, product, '销售', -num(record.qty), String(order.code ?? ''), `点单提交：${String(record.productName ?? product.name)} × ${String(record.qty)}`, context.actor.id);
      }
    }
    if (context.entity === 'BottleKeep') {
      const product = relatedRow('Product', record.product, 'name');
      if (product) moveStock(record.store, product, '寄存', -num(record.qty), String(record.code ?? ''), '寄存成立，从可售库存扣除', context.actor.id);
    }
  },

  beforeTransition(context) {
    const record = context.record as unknown as Row | undefined;
    if (!record) return;
    if (context.entity === 'Order' && context.to === '已结账') {
      if (lineTotalOf(record) <= 0) {
        throw new DomainRepositoryError('BAD_REQUEST', '订单没有可结算的明细，不能结账');
      }
    }
    if (context.entity === 'Transfer' && context.to === '在途') {
      const from = relatedRow('Store', record.fromStore, 'name');
      const product = relatedRow('Product', record.product, 'name');
      if (from && product) {
        const available = rowsOf('StockMovement')
          .filter(row => refersTo(row.store, from, 'name') && refersTo(row.product, product, 'name'))
          .reduce((sum, row) => sum + num(row.qty), 0);
        if (available < num(record.qty)) {
          throw new DomainRepositoryError('CONFLICT', `转出门店「${String(from.name)}」的「${String(product.name)}」可用库存为 ${available}，不足 ${String(record.qty)}`);
        }
      }
    }
  },

  afterTransition(record, context) {
    const to = String(context.to ?? '');
    if (context.entity === 'Order') {
      if (to === '已结账') {
        const settled = settleCheckout({ ...(record as unknown as Record<string, unknown>), id: String(record.id) } as Row, {});
        patchRow('Order', String(record.id), settled as Record<string, unknown>);
        releaseTable({ ...(record as unknown as Record<string, unknown>), id: String(record.id) } as Row);
      }
      if (to === '已取消' || to === '已合并') {
        const order = { ...(record as unknown as Record<string, unknown>), id: String(record.id) } as Row;
        releaseTable(order);
        if (to === '已取消') {
          for (const line of rowsOf('OrderLine')) {
            if (!refersTo(line.order, order, 'code') || line.status === '已作废') continue;
            const product = relatedRow('Product', line.product, 'name');
            if (product) moveStock(order.store, product, '取消恢复', num(line.qty), String(order.code ?? ''), `订单取消：${String(order.cancelReason ?? '')}`, context.actor.id);
          }
        }
      }
    }
    if (context.entity === 'OrderLine' && (to === '已更正' || to === '已作废')) {
      const line = { ...(record as unknown as Record<string, unknown>), id: String(record.id) } as Row;
      const order = relatedRow('Order', line.order, 'code');
      const product = relatedRow('Product', line.product, 'name');
      const restored = to === '已作废' ? num(line.qty) : num(line.qty) - num(line.correctedQty);
      if (order && product && restored > 0) {
        moveStock(order.store, product, '更正恢复', restored, String(order.code ?? ''), `明细更正：${String(line.correctionReason ?? '')}`, context.actor.id);
      }
    }
    if (context.entity === 'BottleKeep' && (to === '已归还' || to === '已取消')) {
      const keep = { ...(record as unknown as Record<string, unknown>), id: String(record.id) } as Row;
      const product = relatedRow('Product', keep.product, 'name');
      if (product) moveStock(keep.store, product, '归还', num(keep.qty), String(keep.code ?? ''), to === '已归还' ? '寄存归还入库' : '寄存取消，退回库存', context.actor.id);
    }
    if (context.entity === 'Transfer') {
      const transfer = { ...(record as unknown as Record<string, unknown>), id: String(record.id) } as Row;
      const product = relatedRow('Product', transfer.product, 'name');
      if (!product) return;
      if (to === '在途') {
        moveStock(transfer.fromStore, product, '调拨出', -num(transfer.qty), String(transfer.code ?? ''), `跨店调拨转出：${String(transfer.reason ?? '')}`, context.actor.id);
      }
      if (to === '已完成') {
        moveStock(transfer.toStore, product, '调拨入', num(transfer.receivedQty || transfer.qty), String(transfer.code ?? ''), '跨店调拨验收入库', context.actor.id);
      }
      if (to === '已取消' && String(context.record?.status ?? '') === '在途') {
        moveStock(transfer.fromStore, product, '调拨入', num(transfer.qty), String(transfer.code ?? ''), '调拨取消，在途数量退回转出门店', context.actor.id);
      }
    }
  },
};
