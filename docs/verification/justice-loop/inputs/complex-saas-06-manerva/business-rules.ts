import type { MutationAuthorizationContext } from './mutation-authorization';
// MANERVA —— 契约说不出来的五条规则：
//   1. 报价批准 → 该项目所有 BOQ 条目锁定（locked），并盖批准日期；锁定的条目除管理员外不可改报价数量 / 单位成本；
//   2. 变更单批准 → 新值写回 BOQ 条目（报价数量或单位成本），锁定也允许（VO 是唯一的合法通道）；
//   3. 交货登记 → 交货单继承采购单的项目；累计到货 ≥ 采购数量则 PO 转「已关闭」，否则转「部分交付」；不能超过待交货数量；
//   4. 付款登记 → 付款继承发票的项目；金额不得超过未付余额（防超付）；累计付清则发票转「已付清」，否则「部分付款」；
//   5. 作废 / 已付清的发票不能再收款。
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
/** 关系列存两种形状（种子写 primaryField，表单写 id），两个都认。 */
function rowByReference(entity: string, primaryField: string, reference: unknown): Row | null {
  if (typeof reference !== 'string' || reference === '') return null;
  return rowsOf(entity).find(row => row.id === reference || row.data[primaryField] === reference) ?? null;
}
const sameRef = (stored: unknown, row: Row, primaryField: string) => stored === row.id || stored === row.data[primaryField];
function num(value: unknown): number {
  const n = typeof value === 'number' ? value : Number(String(value ?? '').replace(/[\s,]/gu, ''));
  return Number.isFinite(n) ? n : 0;
}
function patch(entity: string, row: Row, values: Record<string, unknown>) {
  domainDatabase
    .prepare('UPDATE manus_records SET data = ?, version = version + 1, updated_at = ? WHERE entity = ? AND id = ?')
    .run(JSON.stringify({ ...row.data, ...values }), Date.now(), entity, row.id);
}
const today = () => new Date().toISOString().slice(0, 10);
const isBlank = (value: unknown) => value === undefined || value === null || value === '';

/** 一张采购单已登记的到货量（不含正在写入的这条）。 */
function deliveredFor(po: Row): number {
  return rowsOf('Delivery').filter(row => sameRef(row.data.purchaseOrder, po, 'number')).reduce((sum, row) => sum + num(row.data.quantity), 0);
}
function paidFor(invoice: Row): number {
  return rowsOf('Payment').filter(row => sameRef(row.data.invoice, invoice, 'number')).reduce((sum, row) => sum + num(row.data.amount), 0);
}

export const businessRules: BusinessRules = {
  beforeCreate(input, context) {
    if (context.entity === 'Delivery') {
      const po = rowByReference('PurchaseOrder', 'number', input.purchaseOrder);
      if (!po) throw new DomainRepositoryError('BAD_REQUEST', `Purchase order ${String(input.purchaseOrder)} not found`);
      if (po.data.status === 'Cancelled' || po.data.status === 'Closed') throw new DomainRepositoryError('BAD_REQUEST', `Purchase order ${String(po.data.number)} is ${String(po.data.status)}; no further deliveries can be recorded`);
      const remaining = num(po.data.quantity) - deliveredFor(po);
      if (context.actor.role !== 'admin' && num(input.quantity) > remaining + 1e-9) {
        throw new DomainRepositoryError('BAD_REQUEST', `Delivered quantity ${num(input.quantity)} exceeds the remaining quantity ${remaining}`);
      }
      return { ...input, project: po.data.project, deliveredOn: isBlank(input.deliveredOn) ? today() : input.deliveredOn };
    }
    if (context.entity === 'Payment') {
      const invoice = rowByReference('Invoice', 'number', input.invoice);
      if (!invoice) throw new DomainRepositoryError('BAD_REQUEST', `Invoice ${String(input.invoice)} not found`);
      if (invoice.data.status === 'Void') throw new DomainRepositoryError('BAD_REQUEST', 'A void invoice cannot receive payments');
      if (invoice.data.status === 'Paid in full') throw new DomainRepositoryError('BAD_REQUEST', 'This invoice is already paid in full; no further payment can be recorded');
      const balance = Math.round((num(invoice.data.amount) - paidFor(invoice)) * 100) / 100;
      if (context.actor.role !== 'admin' && num(input.amount) > balance + 1e-9) {
        throw new DomainRepositoryError('BAD_REQUEST', `Payment ${num(input.amount)} exceeds the outstanding balance ${balance} (overpayment guard)`);
      }
      return { ...input, project: invoice.data.project, paidOn: isBlank(input.paidOn) ? today() : input.paidOn };
    }
  },
  afterCreate(record, context) {
    if (context.entity === 'Delivery') {
      const po = rowByReference('PurchaseOrder', 'number', record.purchaseOrder);
      if (!po) return;
      const delivered = deliveredFor(po);
      const next = delivered >= num(po.data.quantity) - 1e-9 ? 'Closed' : 'Partially delivered';
      if (po.data.status !== next && po.data.status !== 'Cancelled') patch('PurchaseOrder', po, { status: next });
    }
    if (context.entity === 'Payment') {
      const invoice = rowByReference('Invoice', 'number', record.invoice);
      if (!invoice) return;
      const paid = paidFor(invoice);
      const next = paid >= num(invoice.data.amount) - 1e-9 ? 'Paid in full' : 'Partially paid';
      if (invoice.data.status !== next && invoice.data.status !== 'Void') patch('Invoice', invoice, { status: next });
    }
  },
  beforeUpdate(input, context) {
    if (context.entity !== 'BoqItem' || context.actor.role === 'admin') return;
    if (context.record?.locked === true) {
      for (const field of ['quantityQuoted', 'unitCost', 'markup'] as const) {
        if (input[field] !== undefined && num(input[field]) !== num(context.record[field])) {
          throw new DomainRepositoryError('BAD_REQUEST', `This BOQ item is locked by an approved quotation; ${field === 'quantityQuoted' ? 'quoted quantity' : field === 'unitCost' ? 'unit cost' : 'markup'} can only change through a change order (VO)`);
        }
      }
    }
  },
  afterTransition(record, context) {
    if (context.entity === 'Quotation' && context.to === 'Approved') {
      const quotation = rowByReference('Quotation', 'number', record.id);
      if (quotation) patch('Quotation', quotation, { approvedOn: today() });
      for (const item of rowsOf('BoqItem').filter(row => row.data.project === record.project || rowByReference('Project', 'code', row.data.project)?.id === rowByReference('Project', 'code', record.project)?.id)) {
        if (item.data.locked !== true) patch('BoqItem', item, { locked: true });
      }
    }
    if (context.entity === 'ChangeOrder' && context.to === 'Approved') {
      const item = rowByReference('BoqItem', 'code', record.boqItem);
      if (!item) return;
      const field = record.changedField === 'Unit cost' ? 'unitCost' : 'quantityQuoted';
      patch('BoqItem', item, { [field]: num(record.newValue) });
    }
  },
};
