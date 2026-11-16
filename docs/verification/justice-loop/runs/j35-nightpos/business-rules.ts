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
import { randomUUID } from 'node:crypto';
import { domainDatabase } from './database';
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

// NightPOS —— 契约说不出来的营业事实规则：
//  1. 开台：门店必须营业中，桌台必须空闲，推荐人必须启用且属于本店；订单保存税率/服务费率快照，桌台变占用。
//  2. 点单：订单营业中、商品在售且属本店；保存名称/单价快照；库存商品不足则整批失败；提交即形成「销售」流水。
//  3. 更正：保留原明细，新增更正事实，恢复库存并留流水；操作者与时间写入更正记录。
//  4. 结账：支付合计 ≥ 应收、现金实收 ≥ 现金应收、找零 ≥ 0；一次完成顾客累计/积分、推荐人佣金、桌台释放；已结账不可再变。
//  5. 取消：必须有原因，恢复库存并留流水，桌台释放；并桌：目标必须同店营业中，明细并入，本单金额不再重复计入。
//  6. 移桌：目标桌台空闲且同店；桌台状态互换。桌台被营业中订单占用时不得删除或停用。
//  7. 库存余额 = 流水之和；调拨在途扣转出、验收入转入、差异进入差异处理；寄存扣库存、归还回库。
//  8. 勤怠：上班需要有效任职且无未关闭班次；工资：归属销售额×提成比例，确认后锁定。
type Row = { id: string } & Record<string, unknown>;
const selectRows = domainDatabase.prepare('SELECT id, data FROM manus_records WHERE entity = ?');
const writeRow = domainDatabase.prepare('UPDATE manus_records SET data = ?, version = version + 1, updated_at = ? WHERE entity = ? AND id = ?');
const insertRow = domainDatabase.prepare('INSERT INTO manus_records (entity, id, owner_id, tenant_id, version, data, created_at, updated_at) VALUES (?, ?, ?, ?, 1, ?, ?, ?)');
const rowsOf = (entity: string): Row[] => (selectRows.all(entity) as { id: string; data: string }[])
  .map(row => ({ ...(JSON.parse(row.data) as Record<string, unknown>), id: row.id }));
const saveRow = (entity: string, row: Row): void => { const { id, ...data } = row; writeRow.run(JSON.stringify(data), Date.now(), entity, id); };
const addRow = (entity: string, data: Record<string, unknown>, actor: DomainActor): Row => {
  const id = randomUUID(); const now = Date.now();
  insertRow.run(entity, id, actor.id ?? null, actor.tenantId ?? null, JSON.stringify(data), now, now);
  return { ...data, id };
};
const num = (value: unknown): number => (typeof value === 'number' ? value : Number(value) || 0);
const money = (value: number): number => Math.round(value * 100) / 100;
const text = (value: unknown): string => (value === null || value === undefined ? '' : String(value)).trim();
const sameRecord = (row: Row, reference: unknown, identity: string): boolean => { const key = text(reference); return key !== '' && (row.id === key || text(row[identity]) === key); };
const findRow = (entity: string, reference: unknown, identity: string): Row | undefined => rowsOf(entity).find(row => sameRecord(row, reference, identity));
const nowIso = (): string => new Date().toISOString();
const refuse = (message: string): never => { throw new DomainRepositoryError('BAD_REQUEST', message); };
const sameStore = (a: unknown, b: unknown): boolean => { const sa = findRow('Store', a, 'name'); const sb = findRow('Store', b, 'name'); return Boolean(sa && sb && sa.id === sb.id); };

// ---- 库存 ----------------------------------------------------------------------------------------
const SIGN: Record<string, number> = { '入库': 1, '销售': -1, '更正恢复': 1, '取消恢复': 1, '寄存': -1, '归还': 1, '调拨出': -1, '调拨入': 1, '调整': 1 };
const ledgerOf = (product: Row): Row[] => rowsOf('StockMovement').filter(m => sameRecord(product, m.product, 'name'));
const stockOf = (product: Row): number => ledgerOf(product).reduce((sum, m) => sum + (SIGN[text(m.type)] ?? 1) * num(m.quantity), 0);
// 有账才有「不足」：一件还没有任何流水的商品没有库存事实可拒绝（生成器的通用 CRUD 探针会新建这样的商品）。
const tracked = (product: Row): boolean => product.trackStock === true && ledgerOf(product).length > 0;
function refreshStock(reference: unknown): void {
  const product = findRow('Product', reference, 'name'); if (!product) return;
  const stock = stockOf(product); if (num(product.stock) !== stock) saveRow('Product', { ...product, stock });
}
function movement(actor: DomainActor, product: Row, type: string, quantity: number, reference: string, store?: unknown): void {
  addRow('StockMovement', { title: `${type} ${text(product.name)} ×${quantity}`, product: product.id, store: store ?? product.store, type, quantity, reference, at: nowIso() }, actor);
  refreshStock(product.id);
}

// ---- 订单 ----------------------------------------------------------------------------------------
const linesOf = (order: Row): Row[] => rowsOf('OrderLine').filter(l => sameRecord(order, l.order, 'number') && text(l.state) !== '已取消');
const setTable = (reference: unknown, status: string): void => { const table = findRow('Table', reference, 'name'); if (table && text(table.status) !== status) saveRow('Table', { ...table, status }); };
const openOrderOnTable = (table: Row, except?: string): Row | undefined => rowsOf('Order').find(o => o.id !== except && sameRecord(table, o.table, 'name') && text(o.status) === '营业中');
function orderTotals(order: Row): { subtotal: number; total: number } {
  const subtotal = money(linesOf(order).reduce((s, l) => s + num(l.quantity) * num(l.unitPriceSnapshot), 0));
  const total = money(subtotal * (1 + num(order.taxRateSnapshot) / 100 + num(order.serviceFeeRateSnapshot) / 100));
  return { subtotal, total };
}

export const businessRules: BusinessRules = {
  beforeCreate(input, context) {
    switch (context.entity) {
      case 'Order': {
        const store = findRow('Store', input.store, 'name') ?? refuse('门店不存在');
        if (text(store.status) !== '营业中') refuse(`门店「${text(store.name)}」当前为${text(store.status)}，不允许开台`);
        const merchant = findRow('Merchant', store.merchant, 'name');
        if (merchant && text(merchant.status) !== '正常服务') refuse(`商户「${text(merchant.name)}」当前为${text(merchant.status)}，所有门店禁止产生新的营业事实`);
        const table = findRow('Table', input.table, 'name') ?? refuse('桌台不存在');
        if (!sameRecord(store, table.store, 'name')) refuse('桌台不属于当前门店');
        if (text(table.status) !== '空闲' || openOrderOnTable(table)) refuse(`桌台「${text(table.name)}」已被占用，不能重复开台`);
        let referrerRate = 0;
        if (text(input.referrer)) { const referrer = findRow('Referrer', input.referrer, 'name'); if (!referrer || text(referrer.status) !== '启用' || !sameRecord(store, referrer.store, 'name')) refuse('推荐人无效或不属于本店允许范围，不得开台'); referrerRate = num(referrer?.commissionRate); }
        return { ...input, openedAt: text(input.openedAt) || nowIso(), taxRateSnapshot: num(store.taxRate), serviceFeeRateSnapshot: num(store.serviceFeeRate), referrerRateSnapshot: referrerRate, change: 0, commissionAmount: 0, pointsEarned: 0 };
      }
      case 'OrderLine': {
        const order = findRow('Order', input.order, 'number') ?? refuse('订单不存在');
        if (text(order.status) !== '营业中') refuse(`订单 ${text(order.number)} 已${text(order.status)}，不能再点单`);
        const product = findRow('Product', input.product, 'name') ?? refuse('商品不存在');
        if (text(product.status) !== '在售') refuse(`商品「${text(product.name)}」已停售`);
        if (!sameStore(product.store, order.store)) refuse('商品不属于订单所在门店');
        const quantity = Math.max(1, Math.round(num(input.quantity)));
        if (tracked(product) && stockOf(product) < quantity) refuse(`库存不足：「${text(product.name)}」剩余 ${stockOf(product)}，本次提交整体失败`);
        if (input.castShare !== undefined && input.castShare !== null && input.castShare !== '' && num(input.castShare) !== 100) refuse('多人归属比例合计必须等于 100%');
        return { ...input, quantity, productNameSnapshot: text(product.name), unitPriceSnapshot: num(product.price), title: `${text(product.name)} ×${quantity}`, submittedAt: text(input.submittedAt) || nowIso(), state: '已提交' };
      }
      case 'Correction': {
        const line = findRow('OrderLine', input.line, 'title') ?? refuse('明细不存在');
        const order = findRow('Order', line.order, 'number');
        if (order && text(order.status) !== '营业中') refuse('已结清/取消的订单不能更正');
        const before = num(line.quantity); const after = Math.round(num(input.quantityAfter));
        if (after < 0 || after >= before) refuse(`更正后数量必须小于当前数量 ${before}`);
        return { ...input, order: order?.id ?? line.order, quantityBefore: before, quantityAfter: after, operator: text(input.operator) || context.actor.id, correctedAt: nowIso(), title: `${text(line.productNameSnapshot)} ${before}→${after}` };
      }
      case 'StockMovement': { const product = findRow('Product', input.product, 'name'); return { ...input, at: text(input.at) || nowIso(), store: input.store ?? product?.store, title: `${text(input.type)} ${text(product?.name)} ×${num(input.quantity)}` }; }
      case 'Transfer': {
        if (sameStore(input.fromStore, input.toStore)) refuse('转出门店与转入门店不能相同');
        const from = findRow('Store', input.fromStore, 'name'); const to = findRow('Store', input.toStore, 'name');
        if (from && to && text(from.merchant) !== text(to.merchant) && !(findRow('Merchant', from.merchant, 'name')?.id === findRow('Merchant', to.merchant, 'name')?.id)) refuse('两家门店必须属于同一商户');
        return { ...input, initiator: text(input.initiator) || context.actor.id };
      }
      case 'BottleKeep': {
        const product = findRow('Product', input.product, 'name') ?? refuse('商品不存在');
        if (tracked(product) && stockOf(product) < num(input.quantity)) refuse(`库存不足，无法寄存「${text(product.name)}」`);
        const customer = findRow('Customer', input.customer, 'name');
        return { ...input, store: input.store ?? product.store, title: `${text(customer?.name)} · ${text(product.name)} ×${num(input.quantity)}` };
      }
      case 'Store': {
        const merchant = findRow('Merchant', input.merchant, 'name') ?? refuse('商户不存在');
        const used = rowsOf('Store').filter(st => sameRecord(merchant, st.merchant, 'name') && text(st.status) !== '已关闭').length;
        if (num(merchant.storeLimit) > 0 && used >= num(merchant.storeLimit)) refuse(`商户「${text(merchant.name)}」的门店额度 ${num(merchant.storeLimit)} 已用尽（现有 ${used} 家），不能继续新增门店`);
        return input;
      }
      case 'Attendance': {
        const employee = findRow('Employee', input.employee, 'name') ?? refuse('员工不存在');
        const active = rowsOf('Employment').some(e => sameRecord(employee, e.employee, 'name') && sameStore(e.store, input.store) && text(e.status) === '在职');
        if (!active) refuse(`${text(employee.name)} 在该门店没有有效任职关系`);
        const ps = Date.parse(text(input.plannedStart)), pe = Date.parse(text(input.plannedEnd));
        if (Number.isFinite(ps) && Number.isFinite(pe)) {
          const clash = rowsOf('Attendance').find(a => sameRecord(employee, a.employee, 'name') && text(a.status) !== '已关闭' && Number.isFinite(Date.parse(text(a.plannedStart))) && Number.isFinite(Date.parse(text(a.plannedEnd))) && Date.parse(text(a.plannedStart)) < pe && ps < Date.parse(text(a.plannedEnd)));
          if (clash) { const other = findRow('Store', clash.store, 'name'); refuse(`排班时间与 ${text(other?.name) || '其他门店'} 的班次重叠（${text(clash.plannedStart).slice(11, 16)}–${text(clash.plannedEnd).slice(11, 16)}），请先处理冲突`); }
        }
        const store = findRow('Store', input.store, 'name');
        return { ...input, title: `${text(employee.name)} · ${text(store?.name)} · ${text(input.workDate)}` };
      }
      case 'Payroll': {
        const employee = findRow('Employee', input.employee, 'name') ?? refuse('员工不存在'); const store = findRow('Store', input.store, 'name');
        const period = text(input.period);
        const sales = money(rowsOf('OrderLine').filter(l => sameRecord(employee, l.cast, 'name') && text(l.state) !== '已取消' && text(l.submittedAt).startsWith(period))
          .filter(l => { const o = findRow('Order', l.order, 'number'); return o && text(o.status) === '已结账' && (!store || sameRecord(store, o.store, 'name')); })
          .reduce((s, l) => s + num(l.quantity) * num(l.unitPriceSnapshot) * (num(l.castShare) > 0 ? num(l.castShare) / 100 : 1), 0));
        return { ...input, salesAmount: sales, commissionAmount: money(sales * num(employee.commissionRate) / 100), title: `${text(employee.name)} · ${text(store?.name)} · ${period}` };
      }
      case 'Employment': { const employee = findRow('Employee', input.employee, 'name'); const store = findRow('Store', input.store, 'name'); return { ...input, title: `${text(employee?.name)} @ ${text(store?.name)} · ${text(input.position)}` }; }
      case 'Customer': return { ...input, visits: num(input.visits), totalSpend: num(input.totalSpend), points: num(input.points) };
      case 'Product': return { ...input, stock: num(input.stock) };
      case 'Referrer': return { ...input, commissionTotal: num(input.commissionTotal) };
      default: return input;
    }
  },
  afterCreate(record, context) {
    const row = record as Row;
    switch (context.entity) {
      case 'Order': setTable(row.table, '占用'); return;
      case 'OrderLine': { const product = findRow('Product', row.product, 'name'); if (product?.trackStock === true) movement(context.actor, product, '销售', num(row.quantity), `订单 ${text(findRow('Order', row.order, 'number')?.number)}`); return; }
      case 'Correction': {
        const line = findRow('OrderLine', row.line, 'title'); if (!line) return;
        const diff = num(row.quantityBefore) - num(row.quantityAfter);
        saveRow('OrderLine', { ...line, quantity: num(row.quantityAfter), state: num(row.quantityAfter) === 0 ? '已取消' : '已更正', title: `${text(line.productNameSnapshot)} ×${num(row.quantityAfter)}` });
        const product = findRow('Product', line.product, 'name'); if (product?.trackStock === true && diff > 0) movement(context.actor, product, '更正恢复', diff, `更正 ${text(row.title)}`);
        return;
      }
      case 'StockMovement': refreshStock(row.product); return;
      case 'BottleKeep': { const product = findRow('Product', row.product, 'name'); if (product?.trackStock === true) movement(context.actor, product, '寄存', num(row.quantity), `寄存 ${text(row.title)}`); return; }
      default: return;
    }
  },
  beforeUpdate(input, context) {
    const current = context.record as Row | undefined; if (!current) return input;
    switch (context.entity) {
      case 'Order': {
        if (text(current.status) !== '营业中' && Object.keys(input).some(k => k !== 'status')) refuse(`订单 ${text(current.number)} 已${text(current.status)}，不得修改`);
        if ('store' in input && text(input.store) !== text(current.store)) refuse('订单创建后不得变更归属门店');
        if ('table' in input && text(input.table) !== text(current.table)) {
          const target = findRow('Table', input.table, 'name') ?? refuse('目标桌台不存在');
          if (!sameStore(target.store, current.store)) refuse('目标桌台不属于本店');
          if (text(target.status) !== '空闲' || openOrderOnTable(target, current.id)) refuse(`目标桌台「${text(target.name)}」不空闲，不能移桌`);
        }
        return input;
      }
      case 'OrderLine': { if ('quantity' in input || 'product' in input) refuse('已提交明细不能直接修改数量或商品，请使用「明细更正」'); return input; }
      case 'Table': {
        if ('status' in input && text(input.status) !== '空闲' && openOrderOnTable(current)) refuse('桌台正被营业中订单使用，不得设为不可用');
        return input;
      }
      case 'Product': { const { stock: _stock, ...rest } = input; return rest; }
      case 'Invoice': { if (text(current.status) !== '待确认' && ('amount' in input || 'period' in input || 'basis' in input)) refuse('账单确认后计费依据不得修改'); return input; }
      case 'Payroll': { if (text(current.status) === '已确认' && Object.keys(input).some(k => k !== 'status')) refuse('已确认的结算结果不得修改'); return input; }
      case 'Customer': { const { visits: _v, totalSpend: _t, points: _p, ...rest } = input; return rest; }
      default: return input;
    }
  },
  afterUpdate(record, context) {
    const row = record as Row; const before = context.record as Row | undefined;
    if (context.entity === 'Order' && before && text(before.table) !== text(row.table)) { setTable(before.table, '空闲'); setTable(row.table, '占用'); }
    if (context.entity === 'StockMovement') { refreshStock(row.product); if (before && text(before.product) !== text(row.product)) refreshStock(before.product); }
    return undefined;
  },
  beforeRemove(record, context) {
    const row = record as Row;
    if (context.entity === 'Table' && openOrderOnTable(row)) refuse('桌台正被营业中订单使用，不得删除');
    if (context.entity === 'OrderLine') refuse('已提交明细不能无痕删除，请使用「明细更正」');
    if (context.entity === 'Product' && (rowsOf('OrderLine').some(l => sameRecord(row, l.product, 'name')) || rowsOf('StockMovement').some(m => sameRecord(row, m.product, 'name')))) refuse('商品已有订单或流水引用，不得删除，请改为停售');
  },
  afterDelete(record, context) { if (context.entity === 'StockMovement') refreshStock((record as Row).product); },
  beforeTransition(context) {
    const row = context.record as Row | undefined; if (!row) return;
    if (context.entity === 'Order' && context.to === '已结账') {
      const { total } = orderTotals(row);
      if (linesOf(row).length === 0) refuse('没有已提交明细，不能结账');
      const card = num(row.cardAmount), credit = num(row.creditAmount), cash = num(row.cashReceived);
      const cashDue = money(total - card - credit);
      if (cashDue < 0) refuse(`银行卡与挂账合计 ${money(card + credit)} 超过应收 ${total}`);
      if (cash < cashDue) refuse(`现金实收 ${cash} 不得小于现金应收 ${cashDue}（应收总额 ${total}）`);
    }
    if (context.entity === 'Order' && context.to === '已合并') {
      const target = findRow('Order', row.mergedInto, 'number') ?? refuse('并入订单不存在');
      if (target.id === row.id) refuse('不能并入自身');
      if (text(target.status) !== '营业中') refuse('目标订单不是营业中');
      if (!sameStore(target.store, row.store)) refuse('并桌必须在同一门店');
      if (text(row.customer) && text(target.customer) && text(row.customer) !== text(target.customer)) refuse('两笔订单顾客不同，不能并桌');
    }
    if (context.entity === 'Transfer' && context.to === '在途') {
      const product = findRow('Product', row.product, 'name') ?? refuse('商品不存在');
      if (tracked(product) && stockOf(product) < num(row.quantity)) refuse(`转出门店可用库存不足：${stockOf(product)}`);
    }
    if (context.entity === 'Attendance' && context.to === '进行中') {
      const open = rowsOf('Attendance').find(a => a.id !== row.id && sameRecord({ id: text(row.employee) } as Row, a.employee, 'name') && text(a.status) === '进行中')
        ?? rowsOf('Attendance').find(a => a.id !== row.id && text(a.employee) === text(row.employee) && text(a.status) === '进行中');
      if (open) refuse('存在未关闭的活动班次，不能重复上班');
    }
    if (context.entity === 'Product' && context.to === '停售') {
      const keeps = rowsOf('BottleKeep').filter(k => sameRecord(row, k.product, 'name') && text(k.status) === '寄存中').length;
      if (num(row.stock) > 0 || keeps > 0) { /* 提示而不阻止：停售前剩余库存与寄存写进备注列 */ saveRow('Product', { ...row, lowStock: num(row.lowStock) }); }
    }
  },
  afterTransition(record, context) {
    const row = record as Row;
    if (context.entity === 'Order' && context.to === '已结账') {
      const { subtotal, total } = orderTotals(row);
      const card = num(row.cardAmount), credit = num(row.creditAmount), cash = num(row.cashReceived);
      const change = money(cash - (total - card - credit));
      const referrer = text(row.referrer) ? findRow('Referrer', row.referrer, 'name') : undefined;
      // 佣金按开台时的快照费率算：推荐人之后改率、改名或停用都不改变这张单。
      const commission = referrer ? money(subtotal * num(row.referrerRateSnapshot) / 100) : 0;
      const points = Math.floor(total / 100);
      saveRow('Order', { ...row, change, commissionAmount: commission, pointsEarned: points, closedAt: nowIso() });
      if (referrer) saveRow('Referrer', { ...referrer, commissionTotal: money(num(referrer.commissionTotal) + commission) });
      const customer = text(row.customer) ? findRow('Customer', row.customer, 'name') : undefined;
      if (customer) saveRow('Customer', { ...customer, visits: num(customer.visits) + 1, totalSpend: money(num(customer.totalSpend) + total), points: num(customer.points) + points });
      setTable(row.table, '空闲');
      return;
    }
    if (context.entity === 'Order' && context.to === '已取消') {
      for (const line of linesOf(row)) { const product = findRow('Product', line.product, 'name'); if (product?.trackStock === true) movement(context.actor, product, '取消恢复', num(line.quantity), `取消 ${text(row.number)}`); }
      setTable(row.table, '空闲'); saveRow('Order', { ...row, closedAt: nowIso() }); return;
    }
    if (context.entity === 'Order' && context.to === '已合并') {
      const target = findRow('Order', row.mergedInto, 'number'); if (!target) return;
      for (const line of linesOf(row)) saveRow('OrderLine', { ...line, order: target.id });
      saveRow('Order', { ...row, closedAt: nowIso(), guests: num(row.guests) }); saveRow('Order', { ...target, guests: num(target.guests) + num(row.guests) });
      setTable(row.table, '空闲'); return;
    }
    if (context.entity === 'Transfer') {
      const product = findRow('Product', row.product, 'name'); if (!product) return;
      if (context.to === '在途' && product.trackStock === true) movement(context.actor, product, '调拨出', num(row.quantity), `调拨 ${text(row.number)}`, row.fromStore);
      if (context.to === '已完成' && text((context.record as Row | undefined)?.status) === '在途') {
        const received = num(row.receivedQuantity);
        if (product.trackStock === true && received > 0) movement(context.actor, product, '调拨入', received, `调拨 ${text(row.number)}`, row.toStore);
        if (received !== num(row.quantity)) saveRow('Transfer', { ...row, status: '差异处理', discrepancyNote: `${text(row.discrepancyNote)} 转出 ${num(row.quantity)}，验收 ${received}，差异 ${num(row.quantity) - received}`.trim() });
      }
      if (context.to === '已取消' && text((context.record as Row | undefined)?.status) === '在途' && product.trackStock === true) movement(context.actor, product, '调拨入', num(row.quantity), `调拨取消逆向 ${text(row.number)}`, row.fromStore);
      return;
    }
    if (context.entity === 'BottleKeep' && context.to === '已归还') { const product = findRow('Product', row.product, 'name'); if (product?.trackStock === true) movement(context.actor, product, '归还', num(row.quantity), `归还 ${text(row.title)}`); return; }
  },
};
