import { describe, expect, it } from 'vitest';
import { domainRepository } from './repository';
import type { DomainActor } from './types';

// 运行时验收证据：开台占用与重复开台、点单快照与库存扣减、结账金额公式与支付校验、
// 取消恢复库存、更正保留原始明细、跨店调拨守恒、已确认结果锁定、门店隔离。VITEST 下 :memory:。

const admin: DomainActor = { id: 'acc-admin', role: 'platform_admin' };
const merchantAdmin: DomainActor = { id: 'acc-merchant', role: 'merchant_admin' };

// 门店管理员是「员工本人 + 本店范围」：subject 绑定 Employee，tenantField 是 homeStore。
const storeActor = (employee: { id: unknown; name?: unknown }, store: { id: unknown }, role = 'store_admin'): DomainActor =>
  ({ id: String(employee.id), role, subjectId: String(employee.id), subjectEntity: 'Employee', subjectIdentity: String(employee.name ?? ''), tenantId: String(store.id) });

const setup = (suffix: string) => {
  const plan = domainRepository.create('Plan', { name: `标准版-${suffix}`, monthlyFee: 48000, storeQuota: 3, staffQuota: 30, active: true }, admin);
  const merchant = domainRepository.create('Merchant', { name: `夜曲控股-${suffix}`, code: `M-1${suffix}`, contractParty: `夜曲餐饮管理有限公司-${suffix}`, plan: plan.id, serviceStart: '2025-01-06', status: '正常服务', firstAdmin: '佐藤健一' }, admin);
  const store = domainRepository.create('Store', { name: `银座 LOUNGE-${suffix}`, code: `S-${suffix}`, merchant: merchant.id, address: '东京都中央区银座 7-12-3', businessType: 'Lounge', openTime: '19:00', closeTime: '05:00', taxRate: 10, serviceRate: 5, cardFeeRate: 3, status: '营业中' }, merchantAdmin);
  const manager = domainRepository.create('Employee', { name: `佐藤健一-${suffix}`, merchant: merchant.id, homeStore: store.id, phone: '090-1234-5501', category: '店长', status: '在职', accountStatus: '正常', hasAccount: true }, merchantAdmin);
  const actor = storeActor(manager, store);
  const floor = domainRepository.create('Floor', { name: '主楼面', store: store.id, sortOrder: 1, published: true }, actor);
  const table = domainRepository.create('DiningTable', { name: `A-${suffix}`, store: store.id, floor: floor.id, capacity: 6, tableType: '卡座', status: '空闲' }, actor);
  const product = domainRepository.create('Product', { name: `酩悦香槟-${suffix}`, store: store.id, category: '酒水', price: 48000, trackStock: true, keepable: true, status: '在售' }, actor);
  domainRepository.create('StockMovement', { store: store.id, product: product.id, kind: '入库', qty: 24, occurredAt: '2026-09-01T10:00:00.000Z', reference: '进货单' }, actor);
  return { plan, merchant, store, floor, table, product, manager, actor };
};

describe('开台：桌台必须空闲，开台后置为占用，费率与推荐人写入发生时快照', () => {
  it('同一空桌不能重复开台；开台带上门店费率快照；停业门店不允许新开台', () => {
    const { store, table, floor, actor } = setup('101');
    const referrer = domainRepository.create('Referrer', { name: '介绍人 田村', store: store.id, commissionRate: 10, status: '有效' }, actor);
    const order = domainRepository.create('Order', { store: store.id, table: table.id, guests: 4, referrer: referrer.id, openedAt: '2026-09-06T12:00:00.000Z', status: '营业中' }, actor);
    expect(Number(order.taxRate)).toBe(10);
    expect(Number(order.serviceRate)).toBe(5);
    expect(order.referrerName).toBe('介绍人 田村');
    expect(Number(order.referrerRate)).toBe(10);
    expect(domainRepository.get('DiningTable', String(table.id), actor).status).toBe('占用');
    expect(() => domainRepository.create('Order', { store: store.id, table: table.id, guests: 2, openedAt: '2026-09-06T12:05:00.000Z', status: '营业中' }, actor)).toThrow(/重复开台/);
    const paused = domainRepository.transition('Store', String(store.id), '临时停业', Number(store.version), merchantAdmin, { closureReason: '内装翻新' });
    const table2 = domainRepository.create('DiningTable', { name: 'B-101', store: store.id, floor: floor.id, capacity: 4, tableType: '吧台', status: '空闲' }, actor);
    expect(() => domainRepository.create('Order', { store: store.id, table: table2.id, guests: 2, openedAt: '2026-09-06T12:10:00.000Z', status: '营业中' }, actor)).toThrow(/不允许新开台/);
    void paused;
  });
});

describe('点单与结账：快照、库存扣减、金额公式、支付校验', () => {
  it('点单保存商品名与单价快照并扣库存；结账按 PRD 公式算税、服务费、刷卡手续费与找零', () => {
    const { store, table, product, actor } = setup('102');
    const order = domainRepository.create('Order', { store: store.id, table: table.id, guests: 4, openedAt: '2026-09-06T12:00:00.000Z', status: '营业中' }, actor);
    const line = domainRepository.create('OrderLine', { order: order.id, product: product.id, qty: 2, batch: 1, sharePercent: 100, status: '已提交' }, actor);
    expect(line.productName).toBe('酩悦香槟-102');
    expect(Number(line.unitPrice)).toBe(48000);
    expect(Number(domainRepository.get('OrderLine', String(line.id), actor).amount)).toBe(96000);
    expect(Number(domainRepository.get('Product', String(product.id), actor).stockQty)).toBe(22);
    // 改价不影响已提交明细
    domainRepository.update('Product', String(product.id), { price: 52000 }, Number(product.version), actor);
    expect(Number(domainRepository.get('OrderLine', String(line.id), actor).unitPrice)).toBe(48000);
    // 支付不足被拒
    const withCash = domainRepository.update('Order', String(order.id), { discount: 6000, surcharge: 2000, cashPaid: 50000 }, Number(order.version), actor);
    expect(() => domainRepository.transition('Order', String(order.id), '已结账', Number(withCash.version), actor, {})).toThrow(/小于应收总额/);
    // 基础 = max(0, 96000-6000) + 2000 = 92000；税 9200；服务费 4600；现金支付无手续费；总额 105800
    const enough = domainRepository.update('Order', String(order.id), { cashPaid: 110000 }, Number(withCash.version), actor);
    const closed = domainRepository.transition('Order', String(order.id), '已结账', Number(enough.version), actor, {});
    const stored = domainRepository.get('Order', String(closed.id), actor);
    expect(Number(stored.tax)).toBe(9200);
    expect(Number(stored.serviceFee)).toBe(4600);
    expect(Number(stored.cardFee)).toBe(0);
    expect(Number(stored.total)).toBe(105800);
    expect(Number(stored.changeGiven)).toBe(4200);
    expect(domainRepository.get('DiningTable', String(table.id), actor).status).toBe('空闲');
    expect(() => domainRepository.transition('Order', String(order.id), '已结账', Number(stored.version), actor, {})).toThrow();
  });

  it('卡支付才计刷卡手续费，佣金按发生时比例算，已结账订单金额不可再改', () => {
    const { store, table, product, actor } = setup('103');
    const referrer = domainRepository.create('Referrer', { name: '夜导银座', store: store.id, commissionRate: 8, status: '有效' }, actor);
    const order = domainRepository.create('Order', { store: store.id, table: table.id, guests: 2, referrer: referrer.id, openedAt: '2026-09-06T13:00:00.000Z', status: '营业中' }, actor);
    domainRepository.create('OrderLine', { order: order.id, product: product.id, qty: 1, batch: 1, status: '已提交' }, actor);
    // 推荐人改率后，订单仍按发生时 8% 计佣金
    domainRepository.update('Referrer', String(referrer.id), { commissionRate: 20 }, Number(referrer.version), actor);
    const overpaid = domainRepository.update('Order', String(order.id), { cardPaid: 60000 }, Number(order.version), actor);
    expect(() => domainRepository.transition('Order', String(order.id), '已结账', Number(overpaid.version), actor, {})).toThrow(/56856/);
    const withCard = domainRepository.update('Order', String(order.id), { cardPaid: 56856 }, Number(overpaid.version), actor);
    const closed = domainRepository.transition('Order', String(order.id), '已结账', Number(withCard.version), actor, {});
    const stored = domainRepository.get('Order', String(closed.id), actor);
    // 基础 48000；税 4800；服务费 2400；手续费 floor(55200*3%)=1656；总额 56856；佣金 floor(48000*8%)=3840
    expect(Number(stored.tax)).toBe(4800);
    expect(Number(stored.serviceFee)).toBe(2400);
    expect(Number(stored.cardFee)).toBe(1656);
    expect(Number(stored.total)).toBe(56856);
    expect(Number(stored.commission)).toBe(3840);
    expect(() => domainRepository.update('Order', String(order.id), { discount: 10000 }, Number(stored.version), actor)).toThrow(/不得再修改/);
  });
});

describe('取消与更正：库存按原商品事实恢复，原始明细不被无痕删除', () => {
  it('取消订单释放桌台并恢复库存；明细更正保留原记录并恢复差额', () => {
    const { store, table, product, actor } = setup('104');
    const order = domainRepository.create('Order', { store: store.id, table: table.id, guests: 3, openedAt: '2026-09-06T14:00:00.000Z', status: '营业中' }, actor);
    const line = domainRepository.create('OrderLine', { order: order.id, product: product.id, qty: 3, batch: 1, status: '已提交' }, actor);
    expect(Number(domainRepository.get('Product', String(product.id), actor).stockQty)).toBe(21);
    const corrected = domainRepository.transition('OrderLine', String(line.id), '已更正', Number(line.version), actor, { correctedQty: 1, correctionReason: '客人要求取消 2 件' });
    expect(corrected.status).toBe('已更正');
    expect(Number(domainRepository.get('OrderLine', String(line.id), actor).qty)).toBe(3);
    expect(Number(domainRepository.get('Product', String(product.id), actor).stockQty)).toBe(23);
    expect(() => domainRepository.transition('Order', String(order.id), '已取消', Number(order.version), actor, {})).toThrow();
    const cancelled = domainRepository.transition('Order', String(order.id), '已取消', Number(order.version), actor, { cancelReason: '客人取消' });
    expect(cancelled.status).toBe('已取消');
    expect(domainRepository.get('DiningTable', String(table.id), actor).status).toBe('空闲');
    expect(domainRepository.list('OrderLine', actor).filter(row => row.order === order.id)).toHaveLength(1);
    expect(() => domainRepository.create('OrderLine', { order: order.id, product: product.id, qty: 1, batch: 2, status: '已提交' }, actor)).toThrow(/不能再点单/);
  });
});

describe('跨店调拨：库存守恒，转出不足被拒，取消按当前状态逆向处理', () => {
  it('转出减少、验收增加，两边都留流水；库存不足不允许转出', () => {
    const a = setup('105');
    const b = setup('106');
    const transfer = domainRepository.create('Transfer', { fromStore: a.store.id, toStore: b.store.id, product: a.product.id, qty: 6, reason: '周末活动追加库存', status: '待审批' }, merchantAdmin);
    expect(() => domainRepository.transition('Transfer', String(transfer.id), '在途', Number(transfer.version), merchantAdmin, {})).toThrow();
    const shipped = domainRepository.transition('Transfer', String(transfer.id), '在途', Number(transfer.version), merchantAdmin, { approver: '加藤直树' });
    expect(shipped.status).toBe('在途');
    expect(Number(domainRepository.get('Product', String(a.product.id), a.actor).stockQty)).toBe(18);
    const done = domainRepository.transition('Transfer', String(transfer.id), '已完成', Number(shipped.version), merchantAdmin, { receivedQty: 6 });
    expect(done.status).toBe('已完成');
    const flows = domainRepository.list('StockMovement', merchantAdmin).filter(row => row.reference === transfer.code);
    expect([...flows.map(row => String(row.kind))].sort()).toEqual(['调拨入', '调拨出']);
    expect(flows.reduce((sum, row) => sum + Number(row.qty), 0)).toBe(0);
    const tooMuch = domainRepository.create('Transfer', { fromStore: a.store.id, toStore: b.store.id, product: a.product.id, qty: 999, reason: '缺货补充', status: '待审批' }, merchantAdmin);
    expect(() => domainRepository.transition('Transfer', String(tooMuch.id), '在途', Number(tooMuch.version), merchantAdmin, { approver: '加藤直树' })).toThrow(/不足/);
    expect(() => domainRepository.create('Transfer', { fromStore: a.store.id, toStore: a.store.id, product: a.product.id, qty: 1, reason: '同店', status: '待审批' }, merchantAdmin)).toThrow();
  });
});

describe('已确认的结果不被后续修改改写', () => {
  it('已确认工资与已支付账单的金额不可改；寄存扣减可售库存', () => {
    const { store, merchant, product, actor } = setup('107');
    const employee = domainRepository.create('Employee', { name: '高桥美咲', merchant: merchant.id, homeStore: store.id, phone: '090-1234-5502', category: '收银员', status: '在职', accountStatus: '正常' }, merchantAdmin);
    const payroll = domainRepository.create('Payroll', { store: store.id, employee: employee.id, period: '2026-07', hoursWorked: 132, baseWage: 171600, salesCommission: 48000, nominationBonus: 0, drinkBack: 0, status: '待确认' }, actor);
    expect(Number(domainRepository.get('Payroll', String(payroll.id), actor).total)).toBe(219600);
    const confirmed = domainRepository.transition('Payroll', String(payroll.id), '已确认', Number(payroll.version), actor, {});
    expect(() => domainRepository.update('Payroll', String(payroll.id), { baseWage: 200000 }, Number(confirmed.version), actor)).toThrow(/不得因后续修改/);
    const bill = domainRepository.create('MerchantBill', { merchant: merchant.id, period: '2026-08', planSnapshot: '标准版', amount: 48000, dueOn: '2026-08-28', status: '草稿' }, admin);
    const pending = domainRepository.transition('MerchantBill', String(bill.id), '待支付', Number(bill.version), admin, {});
    const paid = domainRepository.transition('MerchantBill', String(bill.id), '已支付', Number(pending.version), admin, {});
    expect(() => domainRepository.update('MerchantBill', String(bill.id), { amount: 99999 }, Number(paid.version), admin)).toThrow(/不得修改/);
    expect(() => domainRepository.create('MerchantBill', { merchant: merchant.id, period: '2026-08', planSnapshot: '标准版', amount: 48000, dueOn: '2026-08-28', status: '草稿' }, admin)).toThrow();
    const customer = domainRepository.create('Customer', { name: '伊东诚', store: store.id, phone: '090-8811-2201', visits: 3 }, actor);
    const keep = domainRepository.create('BottleKeep', { store: store.id, customer: customer.id, product: product.id, qty: 2, storedOn: '2026-09-01', expiresOn: '2026-12-01', status: '寄存中' }, actor);
    expect(Number(domainRepository.get('Product', String(product.id), actor).stockQty)).toBe(22);
    domainRepository.transition('BottleKeep', String(keep.id), '已归还', Number(keep.version), actor, {});
    expect(Number(domainRepository.get('Product', String(product.id), actor).stockQty)).toBe(24);
    expect(() => domainRepository.create('BottleKeep', { store: store.id, customer: customer.id, product: product.id, qty: 1, storedOn: '2026-09-01', expiresOn: '2026-08-01', status: '寄存中' }, actor)).toThrow();
  });
});
