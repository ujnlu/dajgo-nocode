import type { MutationAuthorizationContext } from './mutation-authorization';
// PT COMEX —— 契约说不出来的强制规则（编号对应请求 §8）：
//   BR-03/BR-31 报价提交复核前，业务单下每一行商品的 NCM 必须已确认、申报范围不得为待确认；
//   BR-13/BR-14 关键来源超过 14 天视为过期，不得静默用于提交审批；
//   BR-12/BR-27 已批准 / 已发送 / 已接受的报价版本只读，关键字段变化必须走新版本；
//   BR-07     正式订单只能由「已被客户接受」的报价版本产生；
//   BR-08     最终装箱单生效时，使该业务单下已批准 / 已发送的报价失效，并在订单上记差异；
//   BR-36     柜号在平台内唯一，别名冲突显式标记而不是静默合并；
//   BR-39     同一文件指纹重复上传登记为「重复疑似」，不静默覆盖或合并；
//   BR-10     第三方提柜结果只能在该订单的运输批次已到港之后回录；
//   BR-44     需申报清单必须绑定「已生效」的最终装箱单，且无未确认 NCM；
//   BR-40     已归档订单不得新增费用；调整项一律待老板审批；
//   BR-11/BR-42 结算需配送已签收、无待审批调整项、已登记结算当日海关实际价格；归档时订单原子进入已归档。
//   BR-24     新报价版本自动回指上一版并冻结上一版金额，页面据此显示逐版差额；
//   BR-35     确认订舱要求订舱号与仍在有效期内的运价，通过后冻结运价快照时间与订舱时汇率；
//   BR-38     结算时回填原报价金额与已收款合计，差异与应补应退由这两列派生；
//   查重      新建客户按 CNPJ/CPF、电话与企业名称查重，命中则拒绝并指向归属冲突流程。
import { DomainRepositoryError } from './error';
import { domainDatabase } from './database';
import type { DomainActor, StoredDomainRecord } from './types';

import type { ScheduledJob } from './scheduled-job-types';
export type { ScheduledJob } from './scheduled-job-types';

export { DomainRepositoryError };

export type BusinessRuleContext = {
  readonly entity: string;
  readonly actor: DomainActor;
  readonly record?: StoredDomainRecord;
  readonly to?: string;
  readonly values?: Readonly<Record<string, unknown>>;
};

type Values = Record<string, unknown>;

export type BusinessRules = {
  readonly scheduledJobs?: readonly ScheduledJob[];
  authorizeMutation?(context: MutationAuthorizationContext): boolean;
  beforeCreate?(input: Values, context: BusinessRuleContext): Values | void;
  afterCreate?(record: StoredDomainRecord, context: BusinessRuleContext): void;
  beforeUpdate?(input: Values, context: BusinessRuleContext): Values | void;
  afterUpdate?(record: StoredDomainRecord, context: BusinessRuleContext): undefined;
  beforeRemove?(record: StoredDomainRecord, context: BusinessRuleContext): void;
  afterRemove?(record: StoredDomainRecord, context: BusinessRuleContext): undefined;
  afterDelete?(record: StoredDomainRecord, context: BusinessRuleContext): void;
  beforeTransition?(context: BusinessRuleContext): void;
  afterTransition?(record: StoredDomainRecord, context: BusinessRuleContext): void;
};

type Row = { id: string; data: Record<string, unknown> };
function rowsOf(entity: string): Row[] {
  return (domainDatabase.prepare('SELECT id, data FROM manus_records WHERE entity = ?').all(entity) as readonly { id: string; data: string }[])
    .map(row => ({ id: row.id, data: JSON.parse(row.data) as Record<string, unknown> }));
}
// 关系列存两种形状：目标行的 id，或目标行的主字段值。两个都要认。
function rowByReference(entity: string, primaryField: string, reference: unknown): Row | null {
  if (typeof reference !== 'string' || reference === '') return null;
  return rowsOf(entity).find(row => row.id === reference || row.data[primaryField] === reference) ?? null;
}
const sameRef = (stored: unknown, row: Row, primaryField: string) => stored === row.id || stored === row.data[primaryField];
function num(value: unknown): number {
  const parsed = typeof value === 'number' ? value : Number(String(value ?? '').replace(/[\s,]/gu, ''));
  return Number.isFinite(parsed) ? parsed : 0;
}
function patch(entity: string, row: Row, values: Record<string, unknown>) {
  domainDatabase.prepare('UPDATE manus_records SET data = ?, version = version + 1, updated_at = ? WHERE entity = ? AND id = ?')
    .run(JSON.stringify({ ...row.data, ...values }), Date.now(), entity, row.id);
}
const today = () => new Date().toISOString().slice(0, 10);
const isBlank = (value: unknown) => value === undefined || value === null || value === '';
const daysSince = (value: unknown) => {
  const at = Date.parse(String(value ?? ''));
  return Number.isFinite(at) ? Math.floor((Date.now() - at) / 86_400_000) : Number.POSITIVE_INFINITY;
};
const SOURCE_FRESH_DAYS = 14;
const QUOTE_READONLY = new Set(['已批准', '已发送客户', '已被客户接受', '已被新版本替代']);

// BR-03 / BR-31：这份业务单下,哪些商品行挡住了报价。
function blockingItems(businessCase: Row | null): string[] {
  if (!businessCase) return [];
  return rowsOf('ProductItem')
    .filter(row => sameRef(row.data.businessCase, businessCase, 'caseNo'))
    .filter(row => row.data.ncmStatus !== '已确认' || row.data.declarationScope === '待确认')
    .map(row => `${String(row.data.itemNo)} ${String(row.data.productName ?? '')}（${String(row.data.ncmStatus)} / ${String(row.data.declarationScope)}）`);
}

export const businessRules: BusinessRules = {
  beforeCreate(input, context) {
    // 新建客户查重：CNPJ/CPF、电话、企业名称任一命中即拒绝，重复客户走归属冲突流程。
    if (context.entity === 'Customer') {
      const normalise = (value: unknown) => String(value ?? '').replace(/[\s.\-/()]/gu, '').toLowerCase();
      const clash = rowsOf('Customer').find(row => (
        (normalise(input.taxId) !== '' && normalise(row.data.taxId) === normalise(input.taxId))
        || (normalise(input.phone) !== '' && normalise(row.data.phone) === normalise(input.phone))
        || (normalise(input.name) !== '' && normalise(row.data.name) === normalise(input.name))
      ));
      if (clash && context.actor.role !== 'admin') {
        throw new DomainRepositoryError('CONFLICT', '已存在客户 ' + String(clash.data.customerNo) + '「' + String(clash.data.name) + '」（CNPJ/CPF ' + String(clash.data.taxId) + '，电话 ' + String(clash.data.phone) + '）：重复客户不能由普通销售再次创建，请把本次线索登记为归属冲突并由老板分配');
      }
    }
    // BR-24：新报价版本自动回指上一版并冻结上一版金额。
    if (context.entity === 'QuoteVersion' && isBlank(input.previousQuote)) {
      const businessCase = rowByReference('BusinessCase', 'caseNo', input.businessCase);
      const previous = businessCase
        ? rowsOf('QuoteVersion')
          .filter(row => sameRef(row.data.businessCase, businessCase, 'caseNo'))
          .sort((left, right) => String(left.data.quoteNo).localeCompare(String(right.data.quoteNo)))
          .at(-1)
        : null;
      if (previous) return { ...input, previousQuote: previous.id, previousTotal: num(previous.data.customerTotal) };
    }
    // BR-39：同一文件指纹重复上传 —— 登记为重复疑似,不静默覆盖也不自动合并业务单。
    if (context.entity === 'IntakeDocument' && typeof input.fileHash === 'string' && input.fileHash !== '') {
      const clash = rowsOf('IntakeDocument').find(row => row.data.fileHash === input.fileHash);
      if (clash) {
        return {
          ...input,
          status: '重复疑似',
          businessCase: null,
          assignReason: `与 ${String(clash.data.docNo)}（${String(clash.data.fileName)}）文件指纹相同，先标重复疑似待人工判断；${String(input.assignReason ?? '')}`.trim(),
        };
      }
    }
    // BR-07：正式订单只能由已被客户接受的报价版本产生。
    if (context.entity === 'ImportOrder') {
      const quote = rowByReference('QuoteVersion', 'quoteNo', input.quoteVersion);
      if (!quote) throw new DomainRepositoryError('BAD_REQUEST', '未找到采用的报价版本，正式订单必须绑定报价快照');
      if (quote.data.status !== '已被客户接受' && context.actor.role !== 'admin') {
        throw new DomainRepositoryError('BAD_REQUEST', `报价版本 ${String(quote.data.quoteNo)} 当前状态为「${String(quote.data.status)}」：只有经两步审批并由客户确认接受的版本才能建立正式订单`);
      }
    }
    // BR-36：柜号在平台内唯一;不同合作方编号只能通过别名映射。
    if (context.entity === 'Shipment' && typeof input.containerNo === 'string' && input.containerNo !== '') {
      const clash = rowsOf('Shipment').find(row => row.data.containerNo === input.containerNo);
      if (clash) throw new DomainRepositoryError('CONFLICT', `柜号 ${String(input.containerNo)} 已登记在运输批次 ${String(clash.data.shipmentNo)} 上；不同合作方的编号请写入「合作方别名编号」，不要重复建柜`);
    }
    // BR-40：已归档订单不得新增费用;自定义附加费一律进待老板审批。
    if (context.entity === 'Charge') {
      const order = rowByReference('ImportOrder', 'orderNo', input.order);
      if (order && order.data.status === '已归档' && context.actor.role !== 'admin') {
        throw new DomainRepositoryError('BAD_REQUEST', `订单 ${String(order.data.orderNo)} 已归档：一期不支持归档后新增费用或调整项`);
      }
      if (input.category === '自定义附加费') return { ...input, status: '待老板审批' };
    }
  },
  beforeUpdate(input, context) {
    // BR-12 / BR-27：已批准及以后的报价版本只读,关键字段变化只能走新版本。
    if (context.entity === 'QuoteVersion' && context.actor.role !== 'admin') {
      const status = String(context.record?.status ?? '');
      if (QUOTE_READONLY.has(status)) {
        const editable = new Set(['status', 'reviewNote', 'customerConfirmChannel']);
        const changed = Object.keys(input).filter(key => !editable.has(key) && input[key] !== context.record?.[key]);
        if (changed.length > 0) {
          throw new DomainRepositoryError('BAD_REQUEST', `报价版本已处于「${status}」，${changed.join('、')} 等关键字段变化必须创建新版本并重新完成两步审批；原版本保持只读`);
        }
      }
    }
    // BR-42：已归档订单不再接受业务字段修改。
    if (context.entity === 'ImportOrder' && context.actor.role !== 'admin' && String(context.record?.status ?? '') === '已归档') {
      const changed = Object.keys(input).filter(key => key !== 'status' && input[key] !== context.record?.[key]);
      if (changed.length > 0) throw new DomainRepositoryError('BAD_REQUEST', `订单已归档：${changed.join('、')} 不可修改，只能通过新增调整项在下一单处理`);
    }
  },
  beforeTransition(context) {
    const record = context.record;
    if (!record) return;
    // BR-35：确认订舱要求订舱号与仍在有效期内的真实运价。
    if (context.entity === 'Shipment' && context.to === '已订舱') {
      if (isBlank(record.bookingNo)) throw new DomainRepositoryError('BAD_REQUEST', '确认订舱前必须先填写船公司给出的订舱号 / SO 号');
      if (num(record.rateAmount) <= 0) throw new DomainRepositoryError('BAD_REQUEST', '确认订舱必须绑定一份真实船司报价：采用运价不能为空');
      const validUntil = String(record.rateValidUntil ?? '');
      if (validUntil !== '' && validUntil < today()) {
        throw new DomainRepositoryError('BAD_REQUEST', '采用的运价有效期至 ' + validUntil + '，已过期：请重新查询船司报价后再确认订舱，过期报价不得冒充采用快照');
      }
    }
    // BR-03 / BR-13 / BR-31：提交资料复核的门禁。
    if (context.entity === 'QuoteVersion' && context.to === '待老板资料复核') {
      const businessCase = rowByReference('BusinessCase', 'caseNo', record.businessCase);
      const blocked = blockingItems(businessCase);
      if (blocked.length > 0) {
        throw new DomainRepositoryError('BAD_REQUEST', `以下商品行未完成 NCM 核实或申报范围待确认，报价不能进入复核：${blocked.slice(0, 3).join('；')}${blocked.length > 3 ? ` 等 ${blocked.length} 行` : ''}`);
      }
      const age = daysSince(record.sourceFetchedAt);
      if (age > SOURCE_FRESH_DAYS) {
        throw new DomainRepositoryError('BAD_REQUEST', `关键费用与汇率来源获取于 ${age} 天前，超过 ${SOURCE_FRESH_DAYS} 天有效期：请刷新来源后重新生成报价版本，过期数据不得静默用于新报价`);
      }
    }
    // 「确认最终 NCM 与申报范围」这条边的名字里有申报范围,就不能在范围还是「待确认」时走完;
    // 不纳入申报则必须有依据（BR-31：不能因为没有 NCM 就自动改成不申报）。
    if (context.entity === 'ProductItem' && context.to === '已确认') {
      if (record.declarationScope === '待确认') {
        throw new DomainRepositoryError('BAD_REQUEST', '确认前必须先选定申报范围：「需报关申报」或「不纳入申报」，不能停在待确认');
      }
      if (record.declarationScope === '不纳入申报' && isBlank(record.excludeReason)) {
        throw new DomainRepositoryError('BAD_REQUEST', '「不纳入申报」必须填写依据：不能因为无法确定 NCM 就把商品改为不申报');
      }
    }
    // BR-10：第三方提柜结果只能在货已到港之后回录。
    if (context.entity === 'DeliveryResult' && context.to === '已回录提柜') {
      const order = rowByReference('ImportOrder', 'orderNo', record.order);
      const arrived = order
        ? rowsOf('Shipment').some(row => sameRef(row.data.order, order, 'orderNo') && row.data.status === '已到港')
        : false;
      if (!arrived && context.actor.role !== 'admin') {
        throw new DomainRepositoryError('BAD_REQUEST', '该订单尚无「已到港」的运输批次：海关或码头未放行前，不得把第三方提柜结果登记为已执行');
      }
    }
    // BR-44：需申报清单必须绑定已生效的最终装箱单,且无未确认 NCM。
    if (context.entity === 'DeclarationList' && context.to === '已生成清单') {
      const revision = rowByReference('ListRevision', 'revisionNo', record.listRevision);
      if (!revision || revision.data.kind !== '最终装箱单' || revision.data.status !== '已生效') {
        throw new DomainRepositoryError('BAD_REQUEST', '需申报清单必须绑定一份「已生效」的最终装箱单版本；请先采用最终装箱单');
      }
      const blocked = blockingItems(rowByReference('BusinessCase', 'caseNo', revision.data.businessCase));
      if (blocked.length > 0) {
        throw new DomainRepositoryError('BAD_REQUEST', `仍有 ${blocked.length} 行商品的 NCM 或申报范围未确认，不能生成需申报清单：${blocked[0]}`);
      }
    }
    // BR-11 / BR-42：结算门禁。
    if (context.entity === 'Settlement' && context.to === '已结算') {
      const order = rowByReference('ImportOrder', 'orderNo', record.order);
      if (!order) throw new DomainRepositoryError('BAD_REQUEST', '结算单未绑定正式订单');
      const delivered = rowsOf('DeliveryResult').some(row => sameRef(row.data.order, order, 'orderNo') && row.data.status === '已签收');
      if (!delivered) throw new DomainRepositoryError('BAD_REQUEST', `订单 ${String(order.data.orderNo)} 尚无「已签收」的配送结果：配送完成且实际费用基本齐全后才能进入最终结算`);
      const pending = rowsOf('Charge').filter(row => sameRef(row.data.order, order, 'orderNo') && row.data.status === '待老板审批');
      if (pending.length > 0) {
        throw new DomainRepositoryError('BAD_REQUEST', `还有 ${pending.length} 笔调整项待老板审批（${String(pending[0].data.name)}）：未审批的调整项不得进入结算`);
      }
      if (num(record.customsActualPrice) <= 0 || isBlank(record.priceSource)) {
        throw new DomainRepositoryError('BAD_REQUEST', '必须先登记结算当天线下取得的海关实际价格及其来源与时间：内部市场参考值不能当作实际海关价格');
      }
    }
  },
  afterTransition(record, context) {
    // BR-35：订舱通过后冻结运价快照时间与订舱时汇率;后续报价或汇率变化不再改写它。
    if (context.entity === 'Shipment' && context.to === '已订舱') {
      const shipment = rowByReference('Shipment', 'shipmentNo', record.id);
      const order = rowByReference('ImportOrder', 'orderNo', record.order);
      const quote = order ? rowByReference('QuoteVersion', 'quoteNo', order.data.quoteVersion) : null;
      if (shipment) patch('Shipment', shipment, { rateFrozenAt: new Date().toISOString(), fxAtBooking: quote ? num(quote.data.fxRate) : 0 });
    }
    // BR-08：最终装箱单生效 —— 使已批准 / 已发送的报价失效,并在订单上记差异。
    if (context.entity === 'ListRevision' && context.to === '已生效' && record.kind === '最终装箱单') {
      const businessCase = rowByReference('BusinessCase', 'caseNo', record.businessCase);
      if (businessCase) {
        // 装箱差异派一张有负责人的重审任务（请求要求提醒有负责人,不是一条日志）。
        insert('Task', {
          taskNo: nextNumber('Task', 'taskNo', 'TSK-'),
          title: '最终装箱单 ' + String(record.revisionNo) + ' 生效，受影响的 NCM / 认证 / 码头 / 报价需重审',
          kind: '装箱差异重审',
          owner: businessCase.data.salesOwner ?? null,
          customer: businessCase.data.customer ?? null,
          businessCase: businessCase.id,
          sourceRef: String(record.revisionNo),
          dueOn: today(),
          resolution: '待重审后回填',
          status: '待办',
        });
        for (const quote of rowsOf('QuoteVersion')) {
          if (!sameRef(quote.data.businessCase, businessCase, 'caseNo')) continue;
          if (quote.data.status !== '已批准' && quote.data.status !== '已发送客户') continue;
          patch('QuoteVersion', quote, {
            status: '已被新版本替代',
            reviewNote: `最终装箱单 ${String(record.revisionNo)} 生效，受影响结论失效，需按新版本重走资料复核与正式审批`,
          });
        }
        for (const order of rowsOf('ImportOrder')) {
          if (!sameRef(order.data.businessCase, businessCase, 'caseNo')) continue;
          patch('ImportOrder', order, {
            finalPackingAdopted: true,
            blockNote: `已采用最终装箱单 ${String(record.revisionNo)}：${String(record.diffNote ?? '与当前清单存在差异')}；受影响的 NCM、认证、码头与报价需重新检查`,
          });
        }
      }
    }
    // BR-42：结算确认与归档原子推进订单。
    if (context.entity === 'Settlement') {
      const settlement = rowByReference('Settlement', 'settlementNo', record.id);
      const order = rowByReference('ImportOrder', 'orderNo', record.order);
      if (context.to === '已结算' && settlement) {
        // BR-38：回填原报价与已收款,差异与应补应退由这两列派生。
        const quote = order ? rowByReference('QuoteVersion', 'quoteNo', order.data.quoteVersion) : null;
        const received = order
          ? rowsOf('Payment')
            .filter(row => sameRef(row.data.order, order, 'orderNo') && String(row.data.kind ?? '').startsWith('客户') && (row.data.status === '已收款' || row.data.status === '部分收款'))
            .reduce((sum, row) => sum + num(row.data.amount), 0)
          : 0;
        patch('Settlement', settlement, {
          settledOn: today(),
          quotedTotal: num(settlement.data.quotedTotal) > 0 ? num(settlement.data.quotedTotal) : (quote ? num(quote.data.customerTotal) : 0),
          receivedTotal: received,
        });
        if (order) patch('ImportOrder', order, { status: '待结算', blockNote: `结算单 ${String(record.settlementNo)} 已生成，等待老板确认佣金快照并归档` });
      }
      if (context.to === '已归档' && order) {
        patch('ImportOrder', order, { status: '已归档', blockNote: '' });
      }
    }
    // BR-40：调整项获批后写回发生时间,便于结算逐行回链。
    if (context.entity === 'Charge' && context.to === '已批准') {
      const charge = rowByReference('Charge', 'chargeNo', record.id);
      if (charge && isBlank(charge.data.occurredAt)) patch('Charge', charge, { occurredAt: new Date().toISOString() });
    }
  },
};
