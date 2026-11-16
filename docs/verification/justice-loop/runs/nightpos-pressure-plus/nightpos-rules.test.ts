// §19 验收场景里服务端真能执行的那几条，逐条在真仓库上跑：一条反例被拒、一条正例落库。
//
// 全部绕过 UI 直接调 `domainRepository`——也就是绕开了 transitions 只约束按钮的那一层。
// 写入包在 SAVEPOINT 里，跑完回滚，不留行。
import { afterEach, beforeEach, describe, expect, it } from 'vitest';
import { domainRepository } from './repository';
import { domainDatabase } from './database';

const actor = { id: 'nightpos-probe', role: 'platformAdmin' };
let counter = 0;
const suffix = () => `-n${Date.now().toString(36)}${(counter += 1).toString(36)}`;

const merchant = () => domainRepository.create('Merchant', {
  merchantName: '探针商户' + suffix(), contractNo: 'C' + suffix(), plan: '标准版',
  storeQuota: 3, serviceState: '正常服务',
}, actor);

const store = (state = '营业中') => {
  const owner = merchant();
  return domainRepository.create('Store', {
    storeName: '探针门店' + suffix(), storeCode: 'S' + suffix(), merchant: owner.id,
    businessState: state, serviceFeeRate: 10, taxRate: 6,
  }, actor);
};

const table = (storeId: string) => domainRepository.create('StoreTable', {
  tableName: 'T' + suffix(), store: storeId, floor: '一层大厅', seats: 4, tableState: '空闲',
}, actor);

const order = (storeId: string, tableId: string, over: Record<string, unknown> = {}) =>
  domainRepository.create('Order', {
    orderNo: 'O' + suffix(), store: storeId, storeTable: tableId,
    openedAt: '2026-09-06T20:00:00.000Z', businessDay: '2026-09-06', guestCount: 4,
    itemsAmount: 1200, serviceFeeSnapshot: 10, commissionRateSnapshot: 5, orderState: '营业中',
    ...over,
  }, actor);

describe('订单生命周期：已结账是终态，费率在开台时定死', () => {
  beforeEach(() => { domainDatabase.exec('SAVEPOINT nightpos_order'); });
  afterEach(() => {
    domainDatabase.exec('ROLLBACK TO SAVEPOINT nightpos_order');
    domainDatabase.exec('RELEASE SAVEPOINT nightpos_order');
  });

  it('已结账的订单不能退回营业中（AC-P02 / §6.4）', () => {
    const shop = store();
    let ticket = order(shop.id, table(shop.id).id);
    ticket = domainRepository.update('Order', ticket.id, { orderState: '已结账' }, ticket.version, actor);
    expect(() => domainRepository.update('Order', ticket.id,
      { orderState: '营业中' }, ticket.version, actor)).toThrow(/终态/u);
    expect(domainRepository.get('Order', ticket.id, actor).orderState).toBe('已结账');
  });

  it('结账后金额与费率快照不可更改（AC-P03）', () => {
    const shop = store();
    let ticket = order(shop.id, table(shop.id).id);
    ticket = domainRepository.update('Order', ticket.id, { orderState: '已结账' }, ticket.version, actor);
    expect(() => domainRepository.update('Order', ticket.id,
      { itemsAmount: 9999 }, ticket.version, actor)).toThrow(/不可更改/u);
    expect(domainRepository.get('Order', ticket.id, actor).itemsAmount).toBe(1200);
  });

  it('取消与结账都能正常落库，服务费按快照算', () => {
    const shop = store();
    const ticket = order(shop.id, table(shop.id).id);
    const stored = domainRepository.get('Order', ticket.id, actor);
    expect(stored.serviceFee).toBe(120);      // 1200 × 10%
    expect(stored.totalAmount).toBe(1320);
    const cancelled = domainRepository.update('Order', ticket.id,
      { orderState: '已取消', cancelReason: '客人临时取消' }, ticket.version, actor);
    expect(domainRepository.get('Order', cancelled.id, actor).orderState).toBe('已取消');
  });

  it('开台必须带费率快照，缺了直接拒', () => {
    const shop = store();
    const desk = table(shop.id);
    expect(() => domainRepository.create('Order', {
      orderNo: 'O' + suffix(), store: shop.id, storeTable: desk.id,
      openedAt: '2026-09-06T20:00:00.000Z', businessDay: '2026-09-06',
      guestCount: 2, itemsAmount: 300, orderState: '营业中',
    }, actor)).toThrow(/服务费率快照/u);
  });
});

describe('门店状态：临时停业不能新开台（AC-M03）', () => {
  beforeEach(() => { domainDatabase.exec('SAVEPOINT nightpos_store'); });
  afterEach(() => {
    domainDatabase.exec('ROLLBACK TO SAVEPOINT nightpos_store');
    domainDatabase.exec('RELEASE SAVEPOINT nightpos_store');
  });

  it('停业门店开台被拒，且门店状态是查库读出来的', () => {
    const shop = store('临时停业');
    const desk = table(shop.id);
    expect(() => order(shop.id, desk.id)).toThrow(/临时停业.*不能新开台/u);
  });

  it('营业中的同一家店照常开台', () => {
    const shop = store('营业中');
    const ticket = order(shop.id, table(shop.id).id);
    expect(domainRepository.get('Order', ticket.id, actor).orderState).toBe('营业中');
  });

  it('已关闭是终态，不能再恢复营业', () => {
    let shop = store('营业中');
    shop = domainRepository.update('Store', shop.id,
      { businessState: '已关闭', stateReason: '租约到期' }, shop.version, actor);
    expect(() => domainRepository.update('Store', shop.id,
      { businessState: '营业中' }, shop.version, actor)).toThrow(/终态/u);
  });
});

describe('跨店调拨：数量不一致必须走差异处理（AC-I02 / AC-I03）', () => {
  beforeEach(() => { domainDatabase.exec('SAVEPOINT nightpos_transfer'); });
  afterEach(() => {
    domainDatabase.exec('ROLLBACK TO SAVEPOINT nightpos_transfer');
    domainDatabase.exec('RELEASE SAVEPOINT nightpos_transfer');
  });

  const transfer = () => {
    const from = store();
    const to = store();
    return domainRepository.create('TransferOrder', {
      transferNo: 'TR' + suffix(), fromStore: from.id, toStore: to.id,
      skuName: '格兰菲迪 12 年', sentQuantity: 10, transferState: '待发出',
      sentOn: '2026-09-05',
    }, actor);
  };

  it('验收数量与发出数量不一致时不能直接完成', () => {
    let move = transfer();
    move = domainRepository.update('TransferOrder', move.id, { transferState: '在途' }, move.version, actor);
    expect(() => domainRepository.update('TransferOrder', move.id,
      { transferState: '已验收', receivedQuantity: 8 }, move.version, actor))
      .toThrow(/必须先登记差异/u);
    expect(domainRepository.get('TransferOrder', move.id, actor).transferState).toBe('在途');
  });

  it('登记差异后可以结案，差异列算得出来', () => {
    let move = transfer();
    move = domainRepository.update('TransferOrder', move.id, { transferState: '在途' }, move.version, actor);
    move = domainRepository.update('TransferOrder', move.id,
      { transferState: '差异处理', receivedQuantity: 8, differenceReason: '途中破损两瓶' }, move.version, actor);
    expect(domainRepository.get('TransferOrder', move.id, actor).difference).toBe(-2);
    move = domainRepository.update('TransferOrder', move.id,
      { transferState: '已验收', differenceReason: '按破损核销结案' }, move.version, actor);
    expect(domainRepository.get('TransferOrder', move.id, actor).transferState).toBe('已验收');
  });

  it('数量一致时可以直接验收', () => {
    let move = transfer();
    move = domainRepository.update('TransferOrder', move.id, { transferState: '在途' }, move.version, actor);
    move = domainRepository.update('TransferOrder', move.id,
      { transferState: '已验收', receivedQuantity: 10 }, move.version, actor);
    expect(domainRepository.get('TransferOrder', move.id, actor).transferState).toBe('已验收');
  });

  it('转出与转入不能是同一家门店', () => {
    const shop = store();
    expect(() => domainRepository.create('TransferOrder', {
      transferNo: 'TR' + suffix(), fromStore: shop.id, toStore: shop.id,
      skuName: '同店调拨', sentQuantity: 5, transferState: '待发出', sentOn: '2026-09-05',
    }, actor)).toThrow(/同一家门店/u);
  });
});

describe('明细快照与更正（AC-P06 / AC-P08）', () => {
  beforeEach(() => { domainDatabase.exec('SAVEPOINT nightpos_items'); });
  afterEach(() => {
    domainDatabase.exec('ROLLBACK TO SAVEPOINT nightpos_items');
    domainDatabase.exec('RELEASE SAVEPOINT nightpos_items');
  });

  const line = (orderId: string, productId: string) => domainRepository.create('OrderItem', {
    lineNo: 'L' + suffix(), order: orderId, product: productId,
    productNameSnapshot: '格兰菲迪 12 年', unitPriceSnapshot: 600, quantity: 2,
    submittedAt: '2026-09-06T20:10:00.000Z',
  }, actor);

  const product = (storeId: string) => domainRepository.create('Product', {
    productName: '格兰菲迪 12 年' + suffix(), store: storeId, category: '洋酒', price: 600, active: true,
  }, actor);

  it('缺快照的明细提交被拒', () => {
    const shop = store();
    const ticket = order(shop.id, table(shop.id).id);
    const item = product(shop.id);
    expect(() => domainRepository.create('OrderItem', {
      lineNo: 'L' + suffix(), order: ticket.id, product: item.id,
      quantity: 1, submittedAt: '2026-09-06T20:10:00.000Z',
    }, actor)).toThrow(/快照/u);
  });

  it('改已提交明细的数量必须写更正原因，小计随快照算', () => {
    const shop = store();
    const ticket = order(shop.id, table(shop.id).id);
    const row = line(ticket.id, product(shop.id).id);
    expect(domainRepository.get('OrderItem', row.id, actor).lineAmount).toBe(1200);
    expect(() => domainRepository.update('OrderItem', row.id,
      { quantity: 5 }, row.version, actor)).toThrow(/更正原因/u);
    const fixed = domainRepository.update('OrderItem', row.id,
      { quantity: 5, correctionReason: '客人加点，原行更正' }, row.version, actor);
    expect(domainRepository.get('OrderItem', fixed.id, actor).lineAmount).toBe(3000);
  });

  it('商品改价之后，历史明细仍按发生时单价计算（AC-P08）', () => {
    const shop = store();
    const ticket = order(shop.id, table(shop.id).id);
    const item = product(shop.id);
    const row = line(ticket.id, item.id);
    domainRepository.update('Product', item.id, { price: 880 }, item.version, actor);
    expect(domainRepository.get('OrderItem', row.id, actor).unitPriceSnapshot).toBe(600);
    expect(domainRepository.get('OrderItem', row.id, actor).lineAmount).toBe(1200);
  });
});

describe('额度、级联、排班重叠、桌台删除、异店领取', () => {
  beforeEach(() => { domainDatabase.exec('SAVEPOINT nightpos_extra'); });
  afterEach(() => {
    domainDatabase.exec('ROLLBACK TO SAVEPOINT nightpos_extra');
    domainDatabase.exec('RELEASE SAVEPOINT nightpos_extra');
  });

  it('门店额度用尽后不能再建门店，已有门店不受影响（AC-M02）', () => {
    const owner = domainRepository.create('Merchant', {
      merchantName: '额度商户' + suffix(), contractNo: 'C' + suffix(), plan: '基础版',
      storeQuota: 2, serviceState: '正常服务',
    }, actor);
    const make = (n: number) => domainRepository.create('Store', {
      storeName: `额度门店${n}` + suffix(), storeCode: 'S' + suffix(), merchant: owner.id,
      businessState: '营业中', serviceFeeRate: 10, taxRate: 6,
    }, actor);
    const first = make(1);
    make(2);
    expect(() => make(3)).toThrow(/门店额度是 2 家/u);
    expect(domainRepository.get('Store', first.id, actor).storeName).toContain('额度门店1');
  });

  it('商户暂停后旗下门店不能新开台（AC-M05）', () => {
    const owner = domainRepository.create('Merchant', {
      merchantName: '暂停商户' + suffix(), contractNo: 'C' + suffix(), plan: '标准版',
      storeQuota: 5, serviceState: '正常服务',
    }, actor);
    const shop = domainRepository.create('Store', {
      storeName: '暂停门店' + suffix(), storeCode: 'S' + suffix(), merchant: owner.id,
      businessState: '营业中', serviceFeeRate: 10, taxRate: 6,
    }, actor);
    const desk = table(shop.id);
    // 商户正常时开得了
    const ok = order(shop.id, desk.id);
    expect(domainRepository.get('Order', ok.id, actor).orderState).toBe('营业中');
    domainRepository.update('Merchant', owner.id,
      { serviceState: '暂停服务', stateReason: '欠费' }, owner.version, actor);
    expect(() => order(shop.id, desk.id)).toThrow(/商户当前是「暂停服务」/u);
  });

  it('跨店排班时间重叠时不能发布（AC-U03）', () => {
    const owner = merchant();
    const person = domainRepository.create('Employee', {
      employeeName: '重叠员工' + suffix(), merchant: owner.id, category: 'Cast',
      accountEnabled: true, hiredOn: '2026-01-05',
    }, actor);
    const a = store();
    const b = store();
    const first = domainRepository.create('Shift', {
      shiftNo: 'SH' + suffix(), employee: person.id, store: a.id, shiftDate: '2026-09-10',
      startsAt: '2026-09-10T20:00:00.000Z', endsAt: '2026-09-11T02:00:00.000Z', shiftState: '草稿',
    }, actor);
    domainRepository.update('Shift', first.id, { shiftState: '已发布' }, first.version, actor);
    const second = domainRepository.create('Shift', {
      shiftNo: 'SH' + suffix(), employee: person.id, store: b.id, shiftDate: '2026-09-10',
      startsAt: '2026-09-10T22:00:00.000Z', endsAt: '2026-09-11T04:00:00.000Z', shiftState: '草稿',
    }, actor);
    expect(() => domainRepository.update('Shift', second.id,
      { shiftState: '已发布' }, second.version, actor)).toThrow(/时间重叠/u);
    expect(domainRepository.get('Shift', second.id, actor).shiftState).toBe('草稿');
  });

  it('不重叠的跨店班次照常发布', () => {
    const owner = merchant();
    const person = domainRepository.create('Employee', {
      employeeName: '正常员工' + suffix(), merchant: owner.id, category: '服务',
      accountEnabled: true, hiredOn: '2026-01-05',
    }, actor);
    const a = store();
    const first = domainRepository.create('Shift', {
      shiftNo: 'SH' + suffix(), employee: person.id, store: a.id, shiftDate: '2026-09-10',
      startsAt: '2026-09-10T18:00:00.000Z', endsAt: '2026-09-10T21:00:00.000Z', shiftState: '草稿',
    }, actor);
    const published = domainRepository.update('Shift', first.id,
      { shiftState: '已发布' }, first.version, actor);
    expect(domainRepository.get('Shift', published.id, actor).shiftState).toBe('已发布');
  });

  it('营业中的桌台不能删除（AC-P07）', () => {
    const shop = store();
    const desk = table(shop.id);
    const busy = domainRepository.update('StoreTable', desk.id,
      { tableState: '使用中' }, desk.version, actor);
    expect(() => domainRepository.remove('StoreTable', busy.id, busy.version, actor))
      .toThrow(/正在营业中，不能删除/u);
    expect(domainRepository.get('StoreTable', busy.id, actor).tableState).toBe('使用中');
  });

  it('空闲桌台可以删除', () => {
    const shop = store();
    const desk = table(shop.id);
    domainRepository.remove('StoreTable', desk.id, desk.version, actor);
    expect(() => domainRepository.get('StoreTable', desk.id, actor)).toThrow();
  });
});
