// NightPOS 营业事实规则 —— 走真实仓储（与 tRPC 同一条路），每条用例在 SAVEPOINT 里。
import { afterEach, beforeEach, describe, expect, it } from 'vitest';
import { domainRepository } from './repository';
import { domainDatabase } from './database';

const platform = { id: 'platform-probe', role: 'platform' };
const merchant = { id: 'merchant-probe', role: 'merchant' };
const storeadmin = { id: 'storeadmin-probe', role: 'storeadmin' };
const staff = { id: 'staff-probe', role: 'staff' };
const num = (value: unknown): number => Number(value) || 0;
let counter = 0;
const suffix = () => ' T' + Date.now().toString(36) + (counter++).toString(36);
const rowsOf = (entity: string) => domainRepository.list(entity, storeadmin) as unknown as Array<Record<string, unknown>>;
const move = (entity: string, id: string, to: string, actor = storeadmin) => domainRepository.transition(entity, id, to, num(domainRepository.get(entity, id, storeadmin).version), actor);
const update = (entity: string, id: string, values: Record<string, unknown>, actor = storeadmin) => domainRepository.update(entity, id, values, num(domainRepository.get(entity, id, storeadmin).version), actor);
function setup() {
  const m = domainRepository.create('Merchant', { name: '商户' + suffix(), contractNo: 'C' + suffix(), planName: '标准版', storeLimit: 3, status: '正常服务' }, platform);
  const store = domainRepository.create('Store', { name: '门店' + suffix(), code: 'S' + suffix(), merchant: m.id, taxRate: 10, serviceFeeRate: 5, status: '营业中' }, merchant);
  const store2 = domainRepository.create('Store', { name: '门店二' + suffix(), code: 'S2' + suffix(), merchant: m.id, taxRate: 10, serviceFeeRate: 0, status: '营业中' }, merchant);
  const t1 = domainRepository.create('Table', { name: 'A1' + suffix(), store: store.id, seats: 4, status: '空闲' }, storeadmin);
  const t2 = domainRepository.create('Table', { name: 'A2' + suffix(), store: store.id, seats: 4, status: '空闲' }, storeadmin);
  const champagne = domainRepository.create('Product', { name: '香槟' + suffix(), store: store.id, category: '酒水', price: 12000, trackStock: true, status: '在售' }, storeadmin);
  domainRepository.create('StockMovement', { product: champagne.id, type: '入库', quantity: 5, reference: '期初' }, storeadmin);
  const service = domainRepository.create('Product', { name: '席位费' + suffix(), store: store.id, category: '服务', price: 3000, trackStock: false, status: '在售' }, storeadmin);
  const referrer = domainRepository.create('Referrer', { name: '推荐人' + suffix(), store: store.id, commissionRate: 10, status: '启用' }, storeadmin);
  const customer = domainRepository.create('Customer', { name: '顾客' + suffix(), store: store.id }, staff);
  const cast = domainRepository.create('Employee', { name: 'Cast' + suffix(), merchant: m.id, category: 'Cast', commissionRate: 20, status: '在职' }, merchant);
  domainRepository.create('Employment', { employee: cast.id, store: store.id, position: 'Cast', storeRole: '门店员工', startDate: '2026-01-01', status: '在职' }, merchant);
  return { m, store, store2, t1, t2, champagne, service, referrer, customer, cast };
}
const openOrder = (s: ReturnType<typeof setup>, table: string, extra: Record<string, unknown> = {}) => domainRepository.create('Order', { store: s.store.id, table, guests: 2, customer: s.customer.id, referrer: s.referrer.id, status: '营业中', ...extra }, staff);
const line = (order: string, product: string, quantity: number, extra: Record<string, unknown> = {}) => domainRepository.create('OrderLine', { order, product, quantity, ...extra }, staff);

describe('NightPOS —— 营业事实规则', () => {
  beforeEach(() => { domainDatabase.exec('SAVEPOINT pos_probe'); });
  afterEach(() => { domainDatabase.exec('ROLLBACK TO SAVEPOINT pos_probe'); domainDatabase.exec('RELEASE SAVEPOINT pos_probe'); });

  it('开台：占用桌台不能重复开台；推荐人必须启用；停业门店不能开台；开台保存税率快照并占用桌台', () => {
    const s = setup();
    const o = openOrder(s, s.t1.id);
    expect(num(o.taxRateSnapshot)).toBe(10);
    expect(domainRepository.get('Table', s.t1.id, staff).status).toBe('占用');
    expect(() => openOrder(s, s.t1.id)).toThrow(/占用/u);
    move('Referrer', s.referrer.id, '停用');
    expect(() => openOrder(s, s.t2.id)).toThrow(/推荐人/u);
    move('Store', s.store.id, '临时停业', merchant);
    expect(() => domainRepository.create('Order', { store: s.store.id, table: s.t2.id, guests: 1, status: '营业中' }, staff)).toThrow(/停业/u);
  });

  it('点单：保存名称/单价快照，库存扣减留流水；库存不足整批失败；改价不影响已提交明细；明细不能直接改数量或删除', () => {
    const s = setup(); const o = openOrder(s, s.t1.id);
    const l1 = line(o.id, s.champagne.id, 2, { cast: s.cast.id, castShare: 100 });
    expect(num(l1.unitPriceSnapshot)).toBe(12000);
    expect(num(l1.lineTotal)).toBe(24000);
    expect(num(domainRepository.get('Product', s.champagne.id, staff).stock)).toBe(3);
    expect(() => line(o.id, s.champagne.id, 4)).toThrow(/库存不足/u);
    expect(num(domainRepository.get('Product', s.champagne.id, staff).stock)).toBe(3);
    update('Product', s.champagne.id, { price: 15000 });
    expect(num(domainRepository.get('OrderLine', l1.id, staff).unitPriceSnapshot)).toBe(12000);
    expect(() => update('OrderLine', l1.id, { quantity: 1 }, staff)).toThrow(/明细更正/u);
    expect(() => domainRepository.remove('OrderLine', l1.id, num(domainRepository.get('OrderLine', l1.id, staff).version), storeadmin)).toThrow(/无痕/u);
    expect(() => line(o.id, s.champagne.id, 1, { castShare: 60 })).toThrow(/100%/u);
  });

  it('更正：保留原明细、新增更正事实、恢复库存并留流水', () => {
    const s = setup(); const o = openOrder(s, s.t1.id);
    const l1 = line(o.id, s.champagne.id, 3);
    const c = domainRepository.create('Correction', { line: l1.id, quantityAfter: 1, reason: '客人退回两瓶' }, staff);
    expect(num(c.quantityBefore)).toBe(3);
    expect(String(c.operator)).toBe('staff-probe');
    const after = domainRepository.get('OrderLine', l1.id, staff);
    expect(num(after.quantity)).toBe(1);
    expect(after.state).toBe('已更正');
    expect(num(domainRepository.get('Product', s.champagne.id, staff).stock)).toBe(4);
    expect(rowsOf('StockMovement').some(m => m.product === s.champagne.id && m.type === '更正恢复' && num(m.quantity) === 2)).toBe(true);
    expect(() => domainRepository.create('Correction', { line: l1.id, quantityAfter: 5, reason: 'x' }, staff)).toThrow(/小于/u);
  });

  it('结账：支付合计与找零校验；一次完成顾客累计/积分、推荐人佣金、桌台释放；已结账不可再改', () => {
    const s = setup(); const o = openOrder(s, s.t1.id);
    line(o.id, s.champagne.id, 1); line(o.id, s.service.id, 2);
    const view = domainRepository.get('Order', o.id, staff);
    expect(num(view.subtotal)).toBe(18000);
    expect(num(view.total)).toBe(20700); // 18000 × (1 + 10% + 5%)
    expect(() => move('Order', o.id, '已结账', staff)).toThrow(/现金实收/u);
    update('Order', o.id, { cardAmount: 10000, cashReceived: 5000 }, staff);
    expect(() => move('Order', o.id, '已结账', staff)).toThrow(/现金实收 5000 不得小于现金应收 10700/u);
    update('Order', o.id, { cashReceived: 11000 }, staff);
    const closed = move('Order', o.id, '已结账', staff);
    expect(closed.status).toBe('已结账');
    const settled = domainRepository.get('Order', o.id, staff);
    expect(num(settled.change)).toBe(300);
    expect(num(settled.commissionAmount)).toBe(1800); // 小计 18000 × 10%
    expect(num(settled.pointsEarned)).toBe(207);
    expect(domainRepository.get('Table', s.t1.id, staff).status).toBe('空闲');
    const cust = domainRepository.get('Customer', s.customer.id, staff);
    expect(num(cust.visits)).toBe(1); expect(num(cust.totalSpend)).toBe(20700); expect(num(cust.points)).toBe(207);
    expect(num(domainRepository.get('Referrer', s.referrer.id, staff).commissionTotal)).toBe(1800);
    expect(() => update('Order', o.id, { guests: 5 }, staff)).toThrow();
    expect(() => line(o.id, s.service.id, 1)).toThrow(/不能再点单/u);
  });

  it('取消：必须有原因，库存恢复并留流水，桌台释放；移桌：目标桌台须空闲且同店，状态互换', () => {
    const s = setup(); const o = openOrder(s, s.t1.id);
    line(o.id, s.champagne.id, 2);
    expect(num(domainRepository.get('Product', s.champagne.id, staff).stock)).toBe(3);
    expect(() => move('Order', o.id, '已取消', staff)).toThrow();
    update('Order', o.id, { table: s.t2.id }, staff);
    expect(domainRepository.get('Table', s.t1.id, staff).status).toBe('空闲');
    expect(domainRepository.get('Table', s.t2.id, staff).status).toBe('占用');
    const o2 = openOrder(s, s.t1.id, { customer: undefined, referrer: undefined });
    expect(() => update('Order', o2.id, { table: s.t2.id }, staff)).toThrow(/不空闲/u);
    update('Order', o.id, { cancelReason: '客人离店' }, staff);
    move('Order', o.id, '已取消', staff);
    expect(num(domainRepository.get('Product', s.champagne.id, staff).stock)).toBe(5);
    expect(domainRepository.get('Table', s.t2.id, staff).status).toBe('空闲');
    expect(rowsOf('StockMovement').some(m => m.type === '取消恢复' && num(m.quantity) === 2)).toBe(true);
  });

  it('并桌：明细并入目标订单，数量与金额守恒，本单不再重复计入', () => {
    const s = setup(); const a = openOrder(s, s.t1.id); const b = openOrder(s, s.t2.id);
    line(a.id, s.service.id, 1); line(b.id, s.service.id, 2);
    update('Order', b.id, { mergedInto: a.id }, staff);
    move('Order', b.id, '已合并', staff);
    expect(num(domainRepository.get('Order', a.id, staff).subtotal)).toBe(9000);
    expect(num(domainRepository.get('Order', b.id, staff).subtotal)).toBe(0);
    expect(num(domainRepository.get('Order', a.id, staff).guests)).toBe(4);
    expect(domainRepository.get('Table', s.t2.id, staff).status).toBe('空闲');
  });

  it('调拨：转出确认扣转出库存并留流水，验收数量不一致进入差异处理；寄存扣库存、归还回库', () => {
    const s = setup();
    const tr = domainRepository.create('Transfer', { product: s.champagne.id, fromStore: s.store.id, toStore: s.store2.id, quantity: 2, reason: '门店二缺货', status: '待确认' }, storeadmin);
    expect(() => domainRepository.create('Transfer', { product: s.champagne.id, fromStore: s.store.id, toStore: s.store.id, quantity: 1, reason: 'x', status: '待确认' }, storeadmin)).toThrow(/不能相同/u);
    move('Transfer', tr.id, '在途');
    expect(num(domainRepository.get('Product', s.champagne.id, staff).stock)).toBe(3);
    update('Transfer', tr.id, { receivedQuantity: 1 });
    move('Transfer', tr.id, '已完成');
    const after = domainRepository.get('Transfer', tr.id, storeadmin);
    expect(after.status).toBe('差异处理');
    expect(String(after.discrepancyNote)).toMatch(/差异 1/u);
    expect(rowsOf('StockMovement').filter(m => m.type === '调拨入').length).toBe(1);
    const keep = domainRepository.create('BottleKeep', { customer: s.customer.id, product: s.champagne.id, quantity: 1, keptAt: '2026-09-06', status: '寄存中' }, staff);
    expect(num(domainRepository.get('Product', s.champagne.id, staff).stock)).toBe(3);
    move('BottleKeep', keep.id, '已归还', staff);
    expect(num(domainRepository.get('Product', s.champagne.id, staff).stock)).toBe(4);
  });

  it('勤怠与工资：无有效任职不能排班，不能重复上班；工资提成 = 归属销售额 × 提成比例，确认后锁定；账单确认后金额不得改', () => {
    const s = setup();
    const outsider = domainRepository.create('Employee', { name: '外人' + suffix(), merchant: s.m.id, category: '服务员', status: '在职' }, merchant);
    expect(() => domainRepository.create('Attendance', { employee: outsider.id, store: s.store.id, workDate: '2026-09-06', status: '已排班' }, storeadmin)).toThrow(/任职/u);
    const a1 = domainRepository.create('Attendance', { employee: s.cast.id, store: s.store.id, workDate: '2026-09-06', status: '已排班' }, storeadmin);
    const a2 = domainRepository.create('Attendance', { employee: s.cast.id, store: s.store.id, workDate: '2026-09-07', status: '已排班' }, storeadmin);
    move('Attendance', a1.id, '进行中', staff);
    expect(() => move('Attendance', a2.id, '进行中', staff)).toThrow(/未关闭/u);
    const closed = move('Attendance', a1.id, '已关闭', staff);
    expect(String(closed.clockOut)).toMatch(/^\d{4}/u);
    const o = openOrder(s, s.t1.id); line(o.id, s.champagne.id, 1, { cast: s.cast.id, castShare: 100 });
    update('Order', o.id, { cashReceived: 20000 }, staff); move('Order', o.id, '已结账', staff);
    const period = new Date().toISOString().slice(0, 7);
    const pay = domainRepository.create('Payroll', { employee: s.cast.id, store: s.store.id, period, baseAmount: 200000, status: '草稿' }, storeadmin);
    expect(num(pay.salesAmount)).toBe(12000);
    expect(num(pay.commissionAmount)).toBe(2400);
    expect(num(domainRepository.get('Payroll', pay.id, storeadmin).total)).toBe(202400);
    update('Payroll', pay.id, { confirmedBy: '店长' });
    move('Payroll', pay.id, '已确认');
    expect(() => update('Payroll', pay.id, { baseAmount: 1 })).toThrow();
    const inv = domainRepository.create('Invoice', { merchant: s.m.id, period: period, storeCount: 2, amount: 50000, status: '待确认' }, platform);
    update('Invoice', inv.id, { basis: '2 家门店 × 标准版', amount: 60000 }, platform);
    move('Invoice', inv.id, '待支付', platform);
    expect(() => update('Invoice', inv.id, { amount: 1 }, platform)).toThrow(/计费依据/u);
  });
  it('商户暂停后所有门店禁止开台；门店额度用尽不能新增门店；已有门店不受影响', () => {
    const s = setup();
    move('Merchant', s.m.id, '暂停服务', platform);
    expect(() => domainRepository.create('Order', { store: s.store.id, table: s.t1.id, guests: 1, status: '营业中' }, staff)).toThrow(/暂停服务/u);
    move('Merchant', s.m.id, '正常服务', platform);
    expect(openOrder(s, s.t1.id).status).toBe('营业中');
    domainRepository.create('Store', { name: '门店三' + suffix(), code: 'S3' + suffix(), merchant: s.m.id, status: '筹备中' }, merchant);
    expect(() => domainRepository.create('Store', { name: '门店四' + suffix(), code: 'S4' + suffix(), merchant: s.m.id, status: '筹备中' }, merchant)).toThrow(/额度 3 已用尽/u);
    expect(domainRepository.get('Store', s.store.id, merchant).status).toBe('营业中');
  });

  it('推荐人改率/停用后，历史佣金仍按开台时的费率计算', () => {
    const s = setup(); const o = openOrder(s, s.t1.id);
    expect(num(o.referrerRateSnapshot)).toBe(10);
    line(o.id, s.service.id, 2);
    update('Referrer', s.referrer.id, { commissionRate: 50 }); move('Referrer', s.referrer.id, '停用');
    update('Order', o.id, { cashReceived: 10000 }, staff); move('Order', o.id, '已结账', staff);
    expect(num(domainRepository.get('Order', o.id, staff).commissionAmount)).toBe(600); // 6000 × 10%，不是 50%
  });

  it('跨店排班时间重叠必须被阻止', () => {
    const s = setup();
    domainRepository.create('Employment', { employee: s.cast.id, store: s.store2.id, position: 'Cast', storeRole: '门店员工', startDate: '2026-01-01', status: '在职' }, merchant);
    domainRepository.create('Attendance', { employee: s.cast.id, store: s.store.id, workDate: '2026-09-08', plannedStart: '2026-09-08T10:00:00.000Z', plannedEnd: '2026-09-08T16:00:00.000Z', status: '已排班' }, storeadmin);
    expect(() => domainRepository.create('Attendance', { employee: s.cast.id, store: s.store2.id, workDate: '2026-09-08', plannedStart: '2026-09-08T15:00:00.000Z', plannedEnd: '2026-09-08T20:00:00.000Z', status: '已排班' }, storeadmin)).toThrow(/重叠/u);
    const ok = domainRepository.create('Attendance', { employee: s.cast.id, store: s.store2.id, workDate: '2026-09-08', plannedStart: '2026-09-08T16:00:00.000Z', plannedEnd: '2026-09-08T20:00:00.000Z', status: '已排班' }, storeadmin);
    expect(ok.status).toBe('已排班');
  });
});
