// KantarERP 自己的规则,契约说不出来的那几条:
//   1. 运单金额 = 数量 × 单价;单价留空时按价格列表取(客户协议价优先,其次通用价,再其次物料基准价)。
//   2. 发票税额/价税合计由服务端按税率算出;收款不能超过发票价税合计的未收部分。
//   3. 矿权使用费结算金额 = 吨数 × 每吨使用费。
//   4. 库存变动:出库不能超过当前库存;每笔变动写「变动后库存」并回写物料库存。
//   5. 发票发送到 NetteFatura 时写回执号(无凭证时为 mock);收款核对确认后,发票收齐即转「已支付」。
import { DomainRepositoryError } from './error';
import { domainDatabase } from './database';
import type { DomainActor, StoredDomainRecord } from './types';
import type { MutationAuthorizationContext } from './mutation-authorization';
import type { ScheduledJob } from './scheduled-job-types';
export type { ScheduledJob } from './scheduled-job-types';
export { DomainRepositoryError };
export type BusinessRuleContext = { readonly entity: string; readonly actor: DomainActor; readonly record?: StoredDomainRecord; readonly to?: string; readonly values?: Readonly<Record<string, unknown>>; };
type Values = Record<string, unknown>;
export type BusinessRules = {
  readonly scheduledJobs?: readonly ScheduledJob[];
  authorizeMutation?(context: MutationAuthorizationContext): boolean;
  beforeCreate?(input: Values, context: BusinessRuleContext): Values | void;
  afterCreate?(record: StoredDomainRecord, context: BusinessRuleContext): void;
  beforeUpdate?(input: Values, context: BusinessRuleContext): Values | void;
  afterUpdate?(record: StoredDomainRecord, context: BusinessRuleContext): undefined;
  afterRemove?(record: StoredDomainRecord, context: BusinessRuleContext): undefined;
  afterDelete?(record: StoredDomainRecord, context: BusinessRuleContext): void;
  beforeTransition?(context: BusinessRuleContext): void;
  afterTransition?(record: StoredDomainRecord, context: BusinessRuleContext): void;
};
type Row = { id: string } & Record<string, unknown>;
const rowsOf = (entity: string): Row[] => (domainDatabase.prepare('SELECT id, data FROM manus_records WHERE entity = ?').all(entity) as { id: string; data: string }[]).map(row => ({ ...(JSON.parse(row.data) as Record<string, unknown>), id: row.id }));
const relatedRow = (entity: string, reference: unknown, primaryField: string): Row | null => (typeof reference === 'string' && reference !== '') ? rowsOf(entity).find(row => row.id === reference || row[primaryField] === reference) ?? null : null;
const writeRow = domainDatabase.prepare('UPDATE manus_records SET data = ?, version = version + 1, updated_at = ? WHERE entity = ? AND id = ?');
function saveRow(entity: string, row: Row): void { const { id, ...data } = row; writeRow.run(JSON.stringify(data), Date.now(), entity, id); }
const text = (value: unknown): string => (typeof value === 'string' ? value : '');
const num = (value: unknown): number => { const n = typeof value === 'number' ? value : Number(value); return Number.isFinite(n) ? n : 0; };
const money = (value: number): number => Math.round(value * 100) / 100;
const today = (): string => new Date().toISOString().slice(0, 10);

/** 价格列表取价:客户协议价 > 通用价 > 物料基准价;只认今天有效的行。 */
export function resolveUnitPrice(materialRef: unknown, accountRef: unknown): number | null {
  const material = relatedRow('Material', materialRef, 'name'); if (!material) return null;
  const account = relatedRow('Account', accountRef, 'name');
  const day = today();
  const live = rowsOf('PriceList').filter(row => (row.material === material.id || row.material === material.name)
    && text(row.validFrom) <= day && (!text(row.validTo) || text(row.validTo) >= day));
  const own = account ? live.find(row => row.account === account.id || row.account === account.name) : undefined;
  const general = live.find(row => !row.account);
  const picked = own ?? general;
  if (picked) return num(picked.unitPrice);
  return num(material.basePrice) > 0 ? num(material.basePrice) : null;
}

export function invoiceTotals(netAmount: number, vatRate: number): { vatAmount: number; total: number } {
  const vatAmount = money(netAmount * vatRate / 100);
  return { vatAmount, total: money(netAmount + vatAmount) };
}

function outstandingOf(invoice: Row, excludePaymentId?: string): number {
  const paid = rowsOf('Payment').filter(row => (row.invoice === invoice.id || row.invoice === invoice.code) && row.id !== excludePaymentId)
    .reduce((sum, row) => sum + num(row.amount), 0);
  return money(num(invoice.total) - paid);
}

export const businessRules: BusinessRules = {
  beforeCreate(input, context) {
    if (context.entity === 'Waybill') {
      const unitPrice = num(input.unitPrice) > 0 ? num(input.unitPrice) : resolveUnitPrice(input.material, input.account);
      if (unitPrice === null) throw new DomainRepositoryError('BAD_REQUEST', '该物料没有可用价格：请填写单价或先在价格列表里维护。');
      const account = relatedRow('Account', input.account, 'name');
      if (account && text(account.status) === '停用') throw new DomainRepositoryError('BAD_REQUEST', `往来账户「${text(account.name)}」已停用，不能开运单。`);
      return { ...input, unitPrice, amount: money(num(input.quantity) * unitPrice) };
    }
    if (context.entity === 'Invoice') {
      const totals = invoiceTotals(num(input.netAmount), num(input.vatRate));
      return { ...input, ...totals };
    }
    if (context.entity === 'RoyaltyStatement') {
      return { ...input, amount: money(num(input.tonnage) * num(input.unitRoyalty)) };
    }
    if (context.entity === 'StockMovement') {
      const material = relatedRow('Material', input.material, 'name');
      if (!material) return input;
      const qty = num(input.quantity); const kind = text(input.kind);
      const after = kind === '入库' ? num(material.stockQty) + qty : kind === '出库' ? num(material.stockQty) - qty : qty;
      if (after < 0) throw new DomainRepositoryError('BAD_REQUEST', `出库 ${qty} 超过「${text(material.name)}」当前库存 ${num(material.stockQty)}。`);
      return { ...input, stockAfter: after };
    }
    if (context.entity === 'Payment') {
      const invoice = relatedRow('Invoice', input.invoice, 'code');
      if (invoice) {
        const outstanding = outstandingOf(invoice);
        if (num(input.amount) > outstanding + 0.005) throw new DomainRepositoryError('BAD_REQUEST', `收款 ${num(input.amount)} 超过发票 ${text(invoice.code)} 未收金额 ${outstanding}。`);
        if (!input.account) return { ...input, account: invoice.account };
      }
      return input;
    }
    return input;
  },
  afterCreate(record, context) {
    if (context.entity !== 'StockMovement') return;
    const row = record as Row; const material = relatedRow('Material', row.material, 'name');
    if (material) saveRow('Material', { ...material, stockQty: num(row.stockAfter) });
  },
  beforeUpdate(input, context) {
    if (context.entity === 'Waybill' && (input.quantity !== undefined || input.unitPrice !== undefined)) {
      const merged = { ...(context.record ?? {}), ...input } as Row;
      return { ...input, amount: money(num(merged.quantity) * num(merged.unitPrice)) };
    }
    if (context.entity === 'Invoice' && (input.netAmount !== undefined || input.vatRate !== undefined)) {
      const merged = { ...(context.record ?? {}), ...input } as Row;
      return { ...input, ...invoiceTotals(num(merged.netAmount), num(merged.vatRate)) };
    }
    if (context.entity === 'RoyaltyStatement' && (input.tonnage !== undefined || input.unitRoyalty !== undefined)) {
      const merged = { ...(context.record ?? {}), ...input } as Row;
      return { ...input, amount: money(num(merged.tonnage) * num(merged.unitRoyalty)) };
    }
    return input;
  },
  beforeTransition(context) {
    if (context.entity === 'Waybill' && context.to === '已发出') {
      const waybill = context.record as Row | undefined;
      if (waybill && !relatedRow('Carrier', waybill.carrier, 'name')) throw new DomainRepositoryError('BAD_REQUEST', '发出前请先在运单上选择承运商。');
      const carrier = waybill ? relatedRow('Carrier', waybill.carrier, 'name') : null;
      if (carrier && text(carrier.status) === '停用') throw new DomainRepositoryError('BAD_REQUEST', `承运商「${text(carrier.name)}」已停用，请更换。`);
    }
    if (context.entity === 'Invoice' && context.to === '已支付') {
      const invoice = context.record as Row | undefined; if (!invoice) return;
      const outstanding = outstandingOf(invoice);
      if (outstanding > 0.005) throw new DomainRepositoryError('BAD_REQUEST', `发票 ${text(invoice.code)} 还有 ${outstanding} 未收，不能标记已支付。`);
    }
  },
  afterTransition(record, context) {
    const row = record as Row;
    if (context.entity === 'Invoice' && text(row.status) === '已发送' && !text(row.netteFaturaRef)) {
      saveRow('Invoice', { ...row, netteFaturaRef: `NF-${String(row.code).replace(/[^0-9]/gu, '').slice(-9) || row.id.slice(0, 8)}` });
      const waybill = relatedRow('Waybill', row.waybill, 'code');
      if (waybill && text(waybill.status) === '已送达') saveRow('Waybill', { ...waybill, status: '已开票' });
    }
    if (context.entity === 'Payment' && text(row.status) === '已确认') {
      const invoice = relatedRow('Invoice', row.invoice, 'code');
      if (invoice && outstandingOf(invoice) <= 0.005 && text(invoice.status) !== '已支付') saveRow('Invoice', { ...invoice, status: '已支付', paidAt: new Date().toISOString() });
    }
  },
};
export default businessRules;
