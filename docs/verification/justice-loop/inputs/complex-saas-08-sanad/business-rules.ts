import type { MutationAuthorizationContext } from './mutation-authorization';
// منصة سند —— 契约说不出来的三条规则：
//   1. 拍卖创建时按四级回退解析佣金率：سوق + فئة → سوق → فئة → عام（CommissionPolicy），都没有则用市场自身的费率；
//   2. 拍卖「إغلاق وتسوية」：盖关闭时间，按已售拍品合计算佣金与 15% VAT，自动生成两条日记账分录
//      （借 النقدية / 贷 إيراد مزادات；借 النقدية / 贷 إيراد عمولة المنصة，含 VAT），并通知农民与经纪人；延期支付仅在市场允许时可选；
//   3. 拍品「رسو المزاد」的成交价不得低于起拍价。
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
function rowByReference(entity: string, primaryField: string, reference: unknown): Row | null {
  if (typeof reference !== 'string' || reference === '') return null;
  return rowsOf(entity).find(row => row.id === reference || row.data[primaryField] === reference) ?? null;
}
const sameRef = (stored: unknown, row: Row, primaryField: string) => stored === row.id || stored === row.data[primaryField];
function num(value: unknown): number { const n = typeof value === 'number' ? value : Number(String(value ?? '').replace(/[\s,]/gu, '')); return Number.isFinite(n) ? n : 0; }
function patch(entity: string, row: Row, values: Record<string, unknown>) {
  domainDatabase.prepare('UPDATE manus_records SET data = ?, version = version + 1, updated_at = ? WHERE entity = ? AND id = ?')
    .run(JSON.stringify({ ...row.data, ...values }), Date.now(), entity, row.id);
}
let entrySeq = 0;
function insert(entity: string, data: Record<string, unknown>) {
  const now = Date.now();
  domainDatabase.prepare('INSERT INTO manus_records (entity, id, owner_id, tenant_id, version, data, created_at, updated_at) VALUES (?, ?, ?, ?, 1, ?, ?, ?)')
    .run(entity, crypto.randomUUID(), null, null, JSON.stringify(data), now, now);
}
function nextEntryNo(): string {
  const existing = rowsOf('JournalEntry').map(row => Number(String(row.data.entryNo ?? '').replace(/\D/gu, ''))).filter(Number.isFinite);
  const next = Math.max(0, ...existing) + 1 + entrySeq++;
  return `JE-${String(next).padStart(4, '0')}`;
}
const isBlank = (value: unknown) => value === undefined || value === null || value === '';
const today = () => new Date().toISOString().slice(0, 10);

/** 四级回退：سوق + فئة → سوق → فئة → عام；都没有则市场费率。 */
function resolveCommission(market: Row | null, category: unknown): number | null {
  const policies = rowsOf('CommissionPolicy').filter(row => row.data.active !== false);
  const forMarket = (row: Row) => market !== null && sameRef(row.data.market, market, 'name');
  const forCategory = (row: Row) => !isBlank(category) && row.data.category === category;
  const tiers: Array<(row: Row) => boolean> = [
    row => row.data.scope === 'سوق + فئة' && forMarket(row) && forCategory(row),
    row => row.data.scope === 'سوق' && forMarket(row),
    row => row.data.scope === 'فئة' && forCategory(row),
    row => row.data.scope === 'عام',
  ];
  for (const matches of tiers) { const hit = policies.find(matches); if (hit) return num(hit.data.rate); }
  return market ? num(market.data.commissionRate) : null;
}

export const businessRules: BusinessRules = {
  beforeCreate(input, context) {
    if (context.entity === 'Auction') {
      const market = rowByReference('Market', 'name', input.market);
      if (input.paymentTerms === 'مؤجل' && market && market.data.deferredPaymentAllowed !== true && context.actor.role !== 'admin') {
        throw new DomainRepositoryError('BAD_REQUEST', `سوق «${String(market.data.name)}» لا يسمح بالدفع المؤجل بحسب سياسته`);
      }
      const rate = isBlank(input.commissionRate) ? resolveCommission(market, input.category) : num(input.commissionRate);
      return { ...input, commissionRate: rate ?? 0 };
    }
  },
  beforeTransition(context) {
    if (context.entity === 'AuctionLot' && context.to === 'مباع') {
      const hammer = num(context.values?.hammerPrice ?? context.record?.hammerPrice);
      const starting = num(context.record?.startingPrice);
      if (hammer < starting) throw new DomainRepositoryError('BAD_REQUEST', `سعر الرسو (${hammer}) أقل من السعر الافتتاحي (${starting})`);
    }
  },
  afterTransition(record, context) {
    if (context.entity === 'Auction' && context.to === 'مغلق') {
      const auction = rowByReference('Auction', 'title', record.id);
      if (!auction) return;
      const lots = rowsOf('AuctionLot').filter(row => sameRef(row.data.auction, auction, 'title') && row.data.status === 'مباع');
      const total = Math.round(lots.reduce((sum, row) => sum + num(row.data.hammerPrice), 0) * 100) / 100;
      const rate = num(auction.data.commissionRate);
      const commission = Math.round(total * rate) / 100;
      const vat = Math.round(commission * 15) / 100;
      const now = new Date().toISOString();
      patch('Auction', auction, { closedAt: now });
      if (total > 0) {
        insert('JournalEntry', { entryNo: nextEntryNo(), entryDate: today(), description: `تسوية مزاد «${String(auction.data.title)}» — إجمالي اللوطات المباعة`, source: 'مزاد', debitAccount: auction.data.paymentTerms === 'مؤجل' ? 'ذمم مدينة (مؤجل)' : 'النقدية', creditAccount: 'إيراد مزادات', amount: total, vatAmount: 0, auction: auction.id, status: 'مرحّل' });
        insert('JournalEntry', { entryNo: nextEntryNo(), entryDate: today(), description: `عمولة المنصة ${rate}% + ضريبة 15% — مزاد «${String(auction.data.title)}»`, source: 'مزاد', debitAccount: 'النقدية', creditAccount: 'إيراد عمولة المنصة', amount: Math.round((commission + vat) * 100) / 100, vatAmount: vat, auction: auction.id, status: 'مرحّل' });
      }
      const farm = rowByReference('Farm', 'name', auction.data.farm);
      const owner = farm ? rowByReference('Member', 'fullName', farm.data.owner) : null;
      const broker = rowByReference('Member', 'fullName', auction.data.broker);
      for (const member of [owner, broker]) {
        if (!member) continue;
        insert('Notification', { title: `أُغلق المزاد «${String(auction.data.title)}»`, member: member.id, kind: 'مزاد', body: `إجمالي المبيعات ${total} ر.س، العمولة ${commission} ر.س، الضريبة ${vat} ر.س — تم توليد قيود اليومية.`, sentAt: now, status: 'غير مقروء' });
      }
    }
  },
};
