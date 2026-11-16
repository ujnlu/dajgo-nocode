// ── PT COMEX：§16 验收标准里服务端真能执行的那些 ───────────────────────────
//
// 契约的 transitions 只约束「界面上按得到哪个按钮」。这里挡的是绕过按钮直接写状态的更新，
// 以及那些不属于状态机、但 PRD 明写的门槛：风险阻断、审批前置、版本不可覆盖、结算前置。
const INQUIRY_PATH: Readonly<Record<string, readonly string[]>> = {
  草稿: ['等待资料'],
  等待资料: ['分析中', '客户放弃'],
  分析中: ['码头评估', '等待资料'],
  码头评估: ['可报价'],
  可报价: ['已关闭'],
  已关闭: [],
  客户放弃: [],
};
const QUOTE_PATH: Readonly<Record<string, readonly string[]>> = {
  草稿: ['待资料复核'],
  待资料复核: ['待老板审批', '已退回'],
  待老板审批: ['已批准', '已退回'],
  已批准: ['已发送', '被新版本替代'],
  已发送: ['已接受', '已拒绝', '已过期'],
  已退回: ['草稿'],
  已接受: [],
  已拒绝: [],
  已过期: [],
  被新版本替代: [],
};
const ORDER_PATH: Readonly<Record<string, readonly string[]>> = {
  已确认: ['执行中'],
  执行中: ['待结算', '暂停', '取消'],
  待结算: ['已归档', '结算阻断'],
  结算阻断: ['待结算'],
  暂停: ['执行中'],
  已归档: [],
  取消: [],
};
const LIST_PATH: Readonly<Record<string, readonly string[]>> = {
  已上传: ['映射中', '解析失败'],
  映射中: ['待确认', '解析失败'],
  待确认: ['已生效'],
  已生效: ['已被新版本替代'],
  解析失败: [],
  已被新版本替代: [],
};
const asText = (value: unknown): string => (typeof value === 'string' ? value.trim() : '');
const asNum = (value: unknown): number => (Number.isFinite(Number(value)) ? Number(value) : Number.NaN);

function refuseOffPath(
  path: Readonly<Record<string, readonly string[]>>, what: string, from: string, to: string,
): void {
  const allowed = path[from];
  if (!allowed) throw new DomainRepositoryError('BAD_REQUEST', `未知的${what}状态「${from}」`);
  if (!allowed.includes(to)) {
    throw new DomainRepositoryError(
      'BAD_REQUEST',
      `${what}不能从「${from}」直接到「${to}」。${allowed.length === 0
        ? '这是终态，之后只能查询不能改写。'
        : `允许的下一步：${allowed.join('、')}。`}`,
    );
  }
}

// 读一行。`repository.ts` 每一处关系解析都是「id 或 primaryField 都认」，手写规则照抄。
function rowOf(entity: string, reference: unknown, primaryField: string): Record<string, unknown> | null {
  const key = asText(reference);
  if (key === '') return null;
  const rows = domainDatabase
    .prepare('select id, data from manus_records where entity = ?')
    .all(entity) as { id: string; data: string }[];
  for (const row of rows) {
    let data: Record<string, unknown>;
    try { data = JSON.parse(row.data) as Record<string, unknown>; } catch { continue; }
    if (row.id === key || asText(data[primaryField]) === key) return { ...data, id: row.id };
  }
  return null;
}

function rowsOf(entity: string): Record<string, unknown>[] {
  const rows = domainDatabase
    .prepare('select id, data from manus_records where entity = ?')
    .all(entity) as { id: string; data: string }[];
  const out: Record<string, unknown>[] = [];
  for (const row of rows) {
    try { out.push({ ...(JSON.parse(row.data) as Record<string, unknown>), id: row.id }); } catch { /* 跳过坏行 */ }
  }
  return out;
}

// AC-05：信息不足、编码失效、监管冲突或高风险时进入复核并阻止报价。
const BLOCKING_COMPLIANCE = new Set(['待补资料', '待核实', '无法确定', '认证缺失', '高风险阻断']);
function refuseQuoteWhenLinesBlocked(inquiryRef: unknown, packingListRef: unknown): void {
  const list = rowOf('PackingList', packingListRef, 'listNo');
  const inquiry = rowOf('InquiryOrder', inquiryRef, 'inquiryNo');
  if (inquiry && inquiry.riskBlocked === true) {
    throw new DomainRepositoryError(
      'BAD_REQUEST',
      '这张业务单标了风险阻断，先完成复核再报价。',
    );
  }
  if (!list) return;
  const listKey = asText(list.id);
  const listName = asText(list.listNo);
  const blocked = rowsOf('ProductLine').filter(line => {
    const owner = asText(line.packingList);
    if (owner !== listKey && owner !== listName) return false;
    return BLOCKING_COMPLIANCE.has(asText(line.complianceState));
  });
  if (blocked.length > 0) {
    const names = blocked.slice(0, 3).map(line => `${asText(line.lineNo)}（${asText(line.complianceState)}）`);
    throw new DomainRepositoryError(
      'BAD_REQUEST',
      `清单里还有 ${blocked.length} 行未完成合规确认：${names.join('、')}${blocked.length > 3 ? ' 等' : ''}。`
      + '这些行先复核到「已确认」或「商品库已复用」才能报价。',
    );
  }
}

// AC-12：报价未批准或客户未确认具体版本时，阻止正式订单建立。
function refuseOrderWithoutAcceptedQuote(quoteRef: unknown): void {
  const quote = rowOf('Quote', quoteRef, 'quoteNo');
  if (!quote) {
    throw new DomainRepositoryError('BAD_REQUEST', '正式订单必须绑定一个具体的报价版本。');
  }
  const state = asText(quote.quoteState);
  if (state !== '已接受') {
    throw new DomainRepositoryError(
      'BAD_REQUEST',
      `报价「${asText(quote.quoteNo)}」当前是「${state}」，只有客户已确认（已接受）的版本才能建立正式订单。`,
    );
  }
  if (asText(quote.confirmedBy) === '' || asText(quote.confirmEvidence) === '') {
    throw new DomainRepositoryError(
      'BAD_REQUEST',
      '客户确认必须留下确认人与证据（AC-13：一期没有客户登录入口，确认由员工代录）。',
    );
  }
}

// AC-11 / AC-15 / AC-43：价格相关数据变化要生成新版本，不能就地改已批准的那一版。
const PRICE_FIELDS = ['goodsAmount', 'internalCost', 'customerAmount', 'exchangeRate', 'packingList', 'terminalPlan'];
const SETTLED_QUOTE_STATES = new Set(['已批准', '已发送', '已接受']);
function refusePriceEditOnSettledQuote(
  previous: Record<string, unknown>, input: Record<string, unknown>,
): void {
  if (!SETTLED_QUOTE_STATES.has(asText(previous.quoteState))) return;
  const changed = PRICE_FIELDS.filter(field =>
    input[field] !== undefined && String(input[field]) !== String(previous[field]));
  if (changed.length === 0) return;
  throw new DomainRepositoryError(
    'BAD_REQUEST',
    `报价已到「${asText(previous.quoteState)}」，${changed.join('、')} 不能就地修改。`
    + '生成新版本（`supersedes` 指向这一版），由老板重新完成资料复核与正式报价审批。',
  );
}

// AC-03：同一业务单的清单历史不可覆盖——已生效的版本不能改数量金额，只能被新版本替代。
const LIST_FROZEN_FIELDS = ['lineCount', 'totalQuantity', 'totalAmount', 'listKind'];
function refuseOverwritingEffectiveList(
  previous: Record<string, unknown>, input: Record<string, unknown>,
): void {
  if (asText(previous.listState) !== '已生效') return;
  const changed = LIST_FROZEN_FIELDS.filter(field =>
    input[field] !== undefined && String(input[field]) !== String(previous[field]));
  if (changed.length === 0) return;
  throw new DomainRepositoryError(
    'BAD_REQUEST',
    `清单「${asText(previous.listNo)}」已生效，${changed.join('、')} 不可覆盖；`
    + '上传新版本，旧版本置为「已被新版本替代」。',
  );
}

// AC-22：海关、码头、D/O、费用或付款存在阻断记录时，不能把提柜结果标记为已完成。
function refusePickupWhileBlocked(previous: Record<string, unknown>, to: string): void {
  if (to !== '已回录提柜' && to !== '已回录入仓' && to !== '已回录签收') return;
  if (previous.blockingRecord !== true) return;
  throw new DomainRepositoryError(
    'BAD_REQUEST',
    `这票存在阻断记录（${asText(previous.blockingNote) || '未写明原因'}），`
    + '先解除阻断再回录提柜结果。',
  );
}

// AC-23：全部配送结果完成后才可结算。
function refuseArchiveWithOpenDelivery(orderRef: unknown): void {
  const order = rowOf('SalesOrder', orderRef, 'orderNo');
  if (!order) return;
  const orderKey = asText(order.id);
  const orderName = asText(order.orderNo);
  const shipments = rowsOf('Shipment').filter(row => {
    const owner = asText(row.order);
    return owner === orderKey || owner === orderName;
  });
  const shipmentKeys = new Set(shipments.flatMap(row => [asText(row.id), asText(row.containerNo)]));
  const customs = rowsOf('CustomsResult').filter(row => shipmentKeys.has(asText(row.shipment)));
  const customsKeys = new Set(customs.flatMap(row => [asText(row.id), asText(row.declarationNo)]));
  const open = rowsOf('DeliveryResult').filter(row =>
    customsKeys.has(asText(row.customs))
    && !['已签收'].includes(asText(row.deliveryState)));
  if (open.length > 0) {
    throw new DomainRepositoryError(
      'BAD_REQUEST',
      `这张订单还有 ${open.length} 条配送结果未签收（${open.slice(0, 2).map(row => asText(row.deliveryNo)).join('、')}），`
      + '全部结果完成后才可结算归档。',
    );
  }
}

// AC-24：客户付款方与订单客户不一致时触发风险标记，不能静默入账。
function flagPayerMismatch(input: Record<string, unknown>): Record<string, unknown> | void {
  const order = rowOf('SalesOrder', input.order, 'orderNo');
  if (!order) return undefined;
  const customer = rowOf('Customer', order.customer, 'customerName');
  const payer = asText(input.payerName);
  if (!customer || payer === '') return undefined;
  const mismatch = payer !== asText(customer.customerName);
  // 严格比较：字段缺席时是 `undefined`，`undefined === false` 为假，所以同名付款也会被显式
  // 写成 `false` 而不是留空——「没标风险」和「没算过」在界面上长得一样，不能混。
  if (input.payerMismatch === mismatch) return undefined;
  return { ...input, payerMismatch: mismatch };
}

export const businessRules: BusinessRules = {
  beforeCreate(input, context) {
    if (context.entity === 'Quote') {
      refuseQuoteWhenLinesBlocked(input.inquiry, input.packingList);
      if (!Number.isFinite(asNum(input.exchangeRate))) {
        throw new DomainRepositoryError('BAD_REQUEST', '报价必须记下汇率快照（AC-09）。');
      }
      const state = asText(input.quoteState);
      if (state !== '' && state !== '草稿') {
        throw new DomainRepositoryError('BAD_REQUEST', '新报价版本只能从「草稿」开始。');
      }
    }
    if (context.entity === 'SalesOrder') {
      refuseOrderWithoutAcceptedQuote(input.quote);
    }
    if (context.entity === 'PaymentRecord') {
      return flagPayerMismatch(input as Record<string, unknown>);
    }
    return undefined;
  },

  beforeUpdate(input, context) {
    const previous = (context.record ?? {}) as Record<string, unknown>;
    const values = input as Record<string, unknown>;
    if (context.entity === 'Quote') {
      const from = asText(previous.quoteState);
      const to = asText(values.quoteState);
      if (to !== '' && to !== from) refuseOffPath(QUOTE_PATH, '报价', from, to);
      refusePriceEditOnSettledQuote(previous, values);
    }
    if (context.entity === 'InquiryOrder') {
      const from = asText(previous.stage);
      const to = asText(values.stage);
      if (to !== '' && to !== from) refuseOffPath(INQUIRY_PATH, '业务单', from, to);
    }
    if (context.entity === 'PackingList') {
      const from = asText(previous.listState);
      const to = asText(values.listState);
      if (to !== '' && to !== from) refuseOffPath(LIST_PATH, '清单', from, to);
      refuseOverwritingEffectiveList(previous, values);
    }
    if (context.entity === 'SalesOrder') {
      const from = asText(previous.orderState);
      const to = asText(values.orderState);
      if (to !== '' && to !== from) refuseOffPath(ORDER_PATH, '订单', from, to);
      if (to === '已归档') refuseArchiveWithOpenDelivery(previous.id ?? values.id);
    }
    if (context.entity === 'CustomsResult') {
      refusePickupWhileBlocked(previous, asText(values.pickupState));
    }
    if (context.entity === 'PaymentRecord') {
      return flagPayerMismatch({ ...previous, ...values });
    }
    return undefined;
  },

  beforeTransition(context) {
    const previous = (context.record ?? {}) as Record<string, unknown>;
    const to = asText(context.to);
    if (context.entity === 'Quote') {
      const from = asText(previous.quoteState);
      if (to !== '' && to !== from) refuseOffPath(QUOTE_PATH, '报价', from, to);
    }
    if (context.entity === 'InquiryOrder') {
      const from = asText(previous.stage);
      if (to !== '' && to !== from) refuseOffPath(INQUIRY_PATH, '业务单', from, to);
    }
    if (context.entity === 'PackingList') {
      const from = asText(previous.listState);
      if (to !== '' && to !== from) refuseOffPath(LIST_PATH, '清单', from, to);
    }
    if (context.entity === 'SalesOrder') {
      const from = asText(previous.orderState);
      if (to !== '' && to !== from) refuseOffPath(ORDER_PATH, '订单', from, to);
      if (to === '已归档') refuseArchiveWithOpenDelivery(previous.id);
    }
    if (context.entity === 'CustomsResult') {
      refusePickupWhileBlocked(previous, to);
    }
  },
};
