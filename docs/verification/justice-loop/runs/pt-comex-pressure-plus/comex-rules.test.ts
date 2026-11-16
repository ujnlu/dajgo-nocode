// §16 验收标准里服务端真能执行的那些，逐条在真仓库上跑：一条反例被拒、一条正例落库。
// 全部直调 `domainRepository`（绕过 UI，也就绕开 transitions 只约束按钮的那一层），
// 写入包在 SAVEPOINT 里，跑完回滚。
import { afterEach, beforeEach, describe, expect, it } from 'vitest';
import { domainRepository } from './repository';
import { domainDatabase } from './database';

const actor = { id: 'comex-probe', role: 'superAdmin' };
let counter = 0;
const suffix = () => `-c${Date.now().toString(36)}${(counter += 1).toString(36)}`;

const customer = () => domainRepository.create('Customer', {
  customerName: '探针客户' + suffix(), cnpj: '12.345.678/0001-' + (counter % 90 + 10),
  country: '巴西', owner: '销售探针', contactName: '联系人', contactChannel: 'WhatsApp',
  createdOn: '2026-08-01',
}, actor);

const inquiry = (over: Record<string, unknown> = {}) => domainRepository.create('InquiryOrder', {
  inquiryNo: 'IQ' + suffix(), customer: customer().id, salesOwner: '销售探针',
  stage: '可报价', originPort: '宁波', ...over,
}, actor);

const packingList = (inquiryId: string, over: Record<string, unknown> = {}) =>
  domainRepository.create('PackingList', {
    listNo: 'PL' + suffix(), inquiry: inquiryId, listKind: '最终装箱单', listState: '已生效',
    lineCount: 2, totalQuantity: 200, totalAmount: 50000, uploadedOn: '2026-08-10', ...over,
  }, actor);

const productLine = (listId: string, state: string) => domainRepository.create('ProductLine', {
  lineNo: 'L' + suffix(), packingList: listId, productName: '样品商品',
  ncmSource: '商品库复用', quantity: 100, unitPrice: 250,
  complianceState: state, declarationScope: '需报关申报',
}, actor);

const tariff = () => domainRepository.create('PortTariff', {
  terminalName: '探针码头' + suffix(), port: 'Santos', handlingFee: 3200,
  storageFeePerDay: 180, freeDays: 7, sourceVersion: 'v2026-08', validUntil: '2027-01-31',
}, actor);

const plan = (inquiryId: string) => domainRepository.create('TerminalPlan', {
  planNo: 'TP' + suffix(), inquiry: inquiryId, tariff: tariff().id, carrier: 'Maersk',
  containerType: '40HQ', oceanFreight: 2800, terminalCost: 9600, recommended: true,
  quoteRef: 'Q-REF' + suffix(), quotedAt: '2026-08-12T09:00:00.000Z', validUntil: '2026-09-30',
}, actor);

const quote = (inq: string, list: string, over: Record<string, unknown> = {}) =>
  domainRepository.create('Quote', {
    quoteNo: 'QT' + suffix(), inquiry: inq, packingList: list, terminalPlan: plan(inq).id,
    versionNo: 1, exchangeRate: 5.4, goodsAmount: 50000, internalCost: 240000,
    customerAmount: 300000, quoteState: '草稿', validUntil: '2026-10-31', ...over,
  }, actor);

describe('AC-05：合规未确认的商品行阻止报价', () => {
  beforeEach(() => { domainDatabase.exec('SAVEPOINT comex_ac05'); });
  afterEach(() => {
    domainDatabase.exec('ROLLBACK TO SAVEPOINT comex_ac05');
    domainDatabase.exec('RELEASE SAVEPOINT comex_ac05');
  });

  it('清单里有「高风险阻断」的行时不能建报价', () => {
    const inq = inquiry();
    const list = packingList(inq.id);
    productLine(list.id, '已确认');
    productLine(list.id, '高风险阻断');
    expect(() => quote(inq.id, list.id)).toThrow(/未完成合规确认/u);
  });

  it('全部行已确认时报价建得起来', () => {
    const inq = inquiry();
    const list = packingList(inq.id);
    productLine(list.id, '已确认');
    productLine(list.id, '商品库已复用');
    const q = quote(inq.id, list.id);
    expect(domainRepository.get('Quote', q.id, actor).quoteState).toBe('草稿');
  });

  it('业务单标了风险阻断时也不能报价', () => {
    const inq = inquiry({ riskBlocked: true });
    const list = packingList(inq.id);
    productLine(list.id, '已确认');
    expect(() => quote(inq.id, list.id)).toThrow(/风险阻断/u);
  });

  it('报价必须带汇率快照（AC-09）', () => {
    const inq = inquiry();
    const list = packingList(inq.id);
    productLine(list.id, '已确认');
    expect(() => domainRepository.create('Quote', {
      quoteNo: 'QT' + suffix(), inquiry: inq.id, packingList: list.id,
      terminalPlan: plan(inq.id).id, versionNo: 1, goodsAmount: 50000,
      internalCost: 240000, customerAmount: 300000, quoteState: '草稿', validUntil: '2026-10-31',
    }, actor)).toThrow(/汇率快照/u);
  });
});

describe('AC-12 / AC-13：没有客户确认的报价不能建正式订单', () => {
  beforeEach(() => { domainDatabase.exec('SAVEPOINT comex_ac12'); });
  afterEach(() => {
    domainDatabase.exec('ROLLBACK TO SAVEPOINT comex_ac12');
    domainDatabase.exec('RELEASE SAVEPOINT comex_ac12');
  });

  const readyQuote = () => {
    const inq = inquiry();
    const list = packingList(inq.id);
    productLine(list.id, '已确认');
    return quote(inq.id, list.id);
  };

  const advance = (q: { id: string; version: number }, state: string, extra: Record<string, unknown> = {}) =>
    domainRepository.update('Quote', q.id, { quoteState: state, ...extra }, q.version, actor);

  it('草稿状态的报价不能建订单', () => {
    const q = readyQuote();
    expect(() => domainRepository.create('SalesOrder', {
      orderNo: 'SO' + suffix(), customer: customer().id, quote: q.id,
      orderState: '已确认', confirmedOn: '2026-08-20', totalAmount: 300000,
    }, actor)).toThrow(/只有客户已确认/u);
  });

  it('走完复核→审批→发送→客户确认后建得起来，并带确认人与证据', () => {
    let q = readyQuote();
    q = advance(q, '待资料复核');
    q = advance(q, '待老板审批');
    q = advance(q, '已批准');
    q = advance(q, '已发送');
    q = advance(q, '已接受', { confirmedBy: '客户 João', confirmEvidence: 'WhatsApp 截图 2026-08-19' });
    const order = domainRepository.create('SalesOrder', {
      orderNo: 'SO' + suffix(), customer: customer().id, quote: q.id,
      orderState: '已确认', confirmedOn: '2026-08-20', totalAmount: 300000,
    }, actor);
    expect(domainRepository.get('SalesOrder', order.id, actor).orderState).toBe('已确认');
  });

  it('跳过审批直接从草稿到已批准被拒', () => {
    const q = readyQuote();
    expect(() => advance(q, '已批准')).toThrow(/不能从「草稿」直接到「已批准」/u);
  });
});

describe('AC-11 / AC-15 / AC-43：已批准的报价不能就地改价', () => {
  beforeEach(() => { domainDatabase.exec('SAVEPOINT comex_ac15'); });
  afterEach(() => {
    domainDatabase.exec('ROLLBACK TO SAVEPOINT comex_ac15');
    domainDatabase.exec('RELEASE SAVEPOINT comex_ac15');
  });

  it('已批准后改客户报价金额被拒，提示生成新版本', () => {
    const inq = inquiry();
    const list = packingList(inq.id);
    productLine(list.id, '已确认');
    let q = quote(inq.id, list.id);
    q = domainRepository.update('Quote', q.id, { quoteState: '待资料复核' }, q.version, actor);
    q = domainRepository.update('Quote', q.id, { quoteState: '待老板审批' }, q.version, actor);
    q = domainRepository.update('Quote', q.id, { quoteState: '已批准' }, q.version, actor);
    expect(() => domainRepository.update('Quote', q.id,
      { customerAmount: 330000 }, q.version, actor)).toThrow(/生成新版本/u);
    expect(domainRepository.get('Quote', q.id, actor).customerAmount).toBe(300000);
  });

  it('只改内部备注不触发重审（AC-15 的反面）', () => {
    const inq = inquiry();
    const list = packingList(inq.id);
    productLine(list.id, '已确认');
    let q = quote(inq.id, list.id);
    q = domainRepository.update('Quote', q.id, { quoteState: '待资料复核' }, q.version, actor);
    q = domainRepository.update('Quote', q.id, { quoteState: '待老板审批' }, q.version, actor);
    q = domainRepository.update('Quote', q.id, { quoteState: '已批准' }, q.version, actor);
    const noted = domainRepository.update('Quote', q.id,
      { reviewNote: '老板口头确认，等客户回签' }, q.version, actor);
    expect(domainRepository.get('Quote', noted.id, actor).quoteState).toBe('已批准');
  });

  it('利润是派生列，客户报价减内部成本', () => {
    const inq = inquiry();
    const list = packingList(inq.id);
    productLine(list.id, '已确认');
    const q = quote(inq.id, list.id);
    expect(domainRepository.get('Quote', q.id, actor).margin).toBe(60000);
  });
});

describe('AC-03：已生效的清单版本不可覆盖', () => {
  beforeEach(() => { domainDatabase.exec('SAVEPOINT comex_ac03'); });
  afterEach(() => {
    domainDatabase.exec('ROLLBACK TO SAVEPOINT comex_ac03');
    domainDatabase.exec('RELEASE SAVEPOINT comex_ac03');
  });

  it('改已生效清单的数量被拒', () => {
    const inq = inquiry();
    const list = packingList(inq.id);
    expect(() => domainRepository.update('PackingList', list.id,
      { totalQuantity: 999 }, list.version, actor)).toThrow(/不可覆盖/u);
    expect(domainRepository.get('PackingList', list.id, actor).totalQuantity).toBe(200);
  });

  it('可以把旧版本置为已被新版本替代', () => {
    const inq = inquiry();
    const list = packingList(inq.id);
    const replaced = domainRepository.update('PackingList', list.id,
      { listState: '已被新版本替代', failReason: '最终装箱单 v2 上传' }, list.version, actor);
    expect(domainRepository.get('PackingList', replaced.id, actor).listState).toBe('已被新版本替代');
  });

  it('清单状态不能从已上传直接跳到已生效', () => {
    const inq = inquiry();
    const list = packingList(inq.id, { listState: '已上传' });
    expect(() => domainRepository.update('PackingList', list.id,
      { listState: '已生效' }, list.version, actor)).toThrow(/不能从「已上传」直接到「已生效」/u);
  });
});

describe('AC-22 / AC-23：阻断记录与未签收配送挡住下一步', () => {
  beforeEach(() => { domainDatabase.exec('SAVEPOINT comex_ac22'); });
  afterEach(() => {
    domainDatabase.exec('ROLLBACK TO SAVEPOINT comex_ac22');
    domainDatabase.exec('RELEASE SAVEPOINT comex_ac22');
  });

  const acceptedQuote = () => {
    const inq = inquiry();
    const list = packingList(inq.id);
    productLine(list.id, '已确认');
    let q = quote(inq.id, list.id);
    for (const state of ['待资料复核', '待老板审批', '已批准', '已发送']) {
      q = domainRepository.update('Quote', q.id, { quoteState: state }, q.version, actor);
    }
    return domainRepository.update('Quote', q.id,
      { quoteState: '已接受', confirmedBy: '客户 Ana', confirmEvidence: '邮件确认' }, q.version, actor);
  };

  const order = () => domainRepository.create('SalesOrder', {
    orderNo: 'SO' + suffix(), customer: customer().id, quote: acceptedQuote().id,
    orderState: '已确认', confirmedOn: '2026-08-20', totalAmount: 300000,
  }, actor);

  it('存在阻断记录时不能回录提柜（AC-22）', () => {
    const so = order();
    const ship = domainRepository.create('Shipment', {
      containerNo: 'CT' + suffix(), order: so.id, billOfLading: 'BL' + suffix(),
      carrier: 'MSC', originPort: '上海', destinationPort: 'Santos',
      originalEtd: '2026-08-25', latestEta: '2026-10-02', etaSource: 'SeaRates',
      shipmentState: '已到港',
    }, actor);
    const customs = domainRepository.create('CustomsResult', {
      declarationNo: 'DI' + suffix(), shipment: ship.id, channel: '红色',
      blockingRecord: true, blockingNote: '税费未付', pickupState: '待回录提柜',
    }, actor);
    expect(() => domainRepository.update('CustomsResult', customs.id,
      { pickupState: '已回录提柜' }, customs.version, actor)).toThrow(/存在阻断记录/u);
  });

  it('阻断解除后可以回录提柜', () => {
    const so = order();
    const ship = domainRepository.create('Shipment', {
      containerNo: 'CT' + suffix(), order: so.id, billOfLading: 'BL' + suffix(),
      carrier: 'COSCO', originPort: '深圳', destinationPort: 'Itajaí',
      originalEtd: '2026-08-25', latestEta: '2026-10-02', etaSource: '船司接口',
      shipmentState: '已到港',
    }, actor);
    const customs = domainRepository.create('CustomsResult', {
      declarationNo: 'DI' + suffix(), shipment: ship.id, channel: '绿色',
      blockingRecord: false, pickupState: '待回录提柜',
    }, actor);
    const moved = domainRepository.update('CustomsResult', customs.id,
      { pickupState: '已回录提柜' }, customs.version, actor);
    expect(domainRepository.get('CustomsResult', moved.id, actor).pickupState).toBe('已回录提柜');
  });

  it('还有未签收配送时订单不能归档（AC-23）', () => {
    const so = order();
    const ship = domainRepository.create('Shipment', {
      containerNo: 'CT' + suffix(), order: so.id, billOfLading: 'BL' + suffix(),
      carrier: 'Maersk', originPort: '宁波', destinationPort: 'Santos',
      originalEtd: '2026-08-25', latestEta: '2026-10-02', etaSource: '人工回录',
      shipmentState: '已到港',
    }, actor);
    const customs = domainRepository.create('CustomsResult', {
      declarationNo: 'DI' + suffix(), shipment: ship.id, channel: '绿色',
      blockingRecord: false, pickupState: '已回录签收',
    }, actor);
    domainRepository.create('DeliveryResult', {
      deliveryNo: 'DL' + suffix(), customs: customs.id, warehouse: '圣保罗仓',
      address: 'Rua A, 100', receivedQuantity: 180, deliveryState: '配送中',
    }, actor);
    let current = domainRepository.update('SalesOrder', so.id, { orderState: '执行中' }, so.version, actor);
    current = domainRepository.update('SalesOrder', current.id, { orderState: '待结算' }, current.version, actor);
    expect(() => domainRepository.update('SalesOrder', current.id,
      { orderState: '已归档' }, current.version, actor)).toThrow(/未签收/u);
  });
});

describe('AC-24：付款方与订单客户不一致时打上风险标记', () => {
  beforeEach(() => { domainDatabase.exec('SAVEPOINT comex_ac24'); });
  afterEach(() => {
    domainDatabase.exec('ROLLBACK TO SAVEPOINT comex_ac24');
    domainDatabase.exec('RELEASE SAVEPOINT comex_ac24');
  });

  it('第三方代付被标成风险，同名付款不被标', () => {
    const buyer = customer();
    const inq = domainRepository.create('InquiryOrder', {
      inquiryNo: 'IQ' + suffix(), customer: buyer.id, salesOwner: '销售探针',
      stage: '可报价', originPort: '宁波',
    }, actor);
    const list = packingList(inq.id);
    productLine(list.id, '已确认');
    let q = quote(inq.id, list.id);
    for (const state of ['待资料复核', '待老板审批', '已批准', '已发送']) {
      q = domainRepository.update('Quote', q.id, { quoteState: state }, q.version, actor);
    }
    q = domainRepository.update('Quote', q.id,
      { quoteState: '已接受', confirmedBy: '客户', confirmEvidence: '邮件' }, q.version, actor);
    const so = domainRepository.create('SalesOrder', {
      orderNo: 'SO' + suffix(), customer: buyer.id, quote: q.id,
      orderState: '已确认', confirmedOn: '2026-08-20', totalAmount: 300000,
    }, actor);
    const third = domainRepository.create('PaymentRecord', {
      paymentNo: 'PM' + suffix(), order: so.id, direction: '收款', category: '预付款',
      amount: 90000, payerName: '第三方贸易公司', paidOn: '2026-08-21',
    }, actor);
    expect(domainRepository.get('PaymentRecord', third.id, actor).payerMismatch).toBe(true);
    const own = domainRepository.create('PaymentRecord', {
      paymentNo: 'PM' + suffix(), order: so.id, direction: '收款', category: '尾款',
      amount: 210000, payerName: buyer.customerName as string, paidOn: '2026-09-05',
    }, actor);
    expect(domainRepository.get('PaymentRecord', own.id, actor).payerMismatch).toBe(false);
  });
});
