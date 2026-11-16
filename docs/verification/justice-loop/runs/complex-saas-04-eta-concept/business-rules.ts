// ETA-CONCEPT CRM'in kendi kuralları — sözleşmenin (contract) söyleyemediği birkaç şey:
//   1. Teklif kalemi: birim fiyat boşsa ürünün satış fiyatı; satır tutarı = miktar × fiyat × (1 − satır iskontosu);
//      satır maliyeti = miktar × ürün maliyeti. Her kalem yazıldığında teklif toplamları yeniden hesaplanır.
//   2. Teklif toplamları, iskonto sırasıyla: satır iskontoları → genel iskonto (%) → nakit iskontosu (%) → ek iskonto (tutar);
//      KDV varsayılan %10; brüt kâr = iskontolu tutar − toplam maliyet.
//   3. Onay: sözleşme (SZ-YYYY-X) otomatik oluşur, cari hesaba "borc" hareketi yazılır. Geri alma / iptal: ters "alacak" hareketi.
//   4. Tahsilat makbuzu: "alacak" hareketi; makbuz iptalinde ters kayıt. Aynı source_type + source_id için tek hareket (tekillik).
//   5. Revizyon: yeni teklif eski teklifin revizyon numarasını 1 artırır; eski sürüm kalır.
import { randomUUID } from 'node:crypto';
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
const insertRow = domainDatabase.prepare('INSERT INTO manus_records (entity, id, owner_id, tenant_id, version, data, created_at, updated_at) VALUES (?, ?, ?, ?, 1, ?, ?, ?)');
function saveRow(entity: string, row: Row): void { const { id, ...data } = row; writeRow.run(JSON.stringify(data), Date.now(), entity, id); }
function addRow(entity: string, data: Record<string, unknown>, actor: DomainActor): Row { const id = randomUUID(); const now = Date.now(); insertRow.run(entity, id, actor.id, actor.tenantId ?? null, JSON.stringify(data), now, now); return { id, ...data }; }
const text = (value: unknown): string => (typeof value === 'string' ? value : '');
const num = (value: unknown): number => { const n = typeof value === 'number' ? value : Number(value); return Number.isFinite(n) ? n : 0; };
const money = (value: number): number => Math.round(value * 100) / 100;
const today = (): string => new Date().toISOString().slice(0, 10);
const refersTo = (value: unknown, row: Row, primaryField: string): boolean => value === row.id || value === row[primaryField];
export const DEFAULT_VAT_RATE = 10;

/** İskonto sırası: satır → genel (%) → nakit (%) → ek (tutar). KDV iskontolu tutar üzerinden. */
export function quoteTotals(items: { lineTotal: number; listTotal: number; lineCost: number }[], quote: { generalDiscountRate?: unknown; cashDiscountRate?: unknown; extraDiscount?: unknown; vatRate?: unknown }) {
  const listTotal = money(items.reduce((sum, item) => sum + item.listTotal, 0));
  const afterLines = money(items.reduce((sum, item) => sum + item.lineTotal, 0));
  const lineDiscountTotal = money(listTotal - afterLines);
  const afterGeneral = money(afterLines * (1 - num(quote.generalDiscountRate) / 100));
  const afterCash = money(afterGeneral * (1 - num(quote.cashDiscountRate) / 100));
  const netTotal = money(Math.max(0, afterCash - num(quote.extraDiscount)));
  const vatRate = quote.vatRate === undefined || quote.vatRate === null || quote.vatRate === '' ? DEFAULT_VAT_RATE : num(quote.vatRate);
  const vatAmount = money(netTotal * vatRate / 100);
  const totalCost = money(items.reduce((sum, item) => sum + item.lineCost, 0));
  return { listTotal, lineDiscountTotal, netTotal, vatAmount, grandTotal: money(netTotal + vatAmount), grossProfit: money(netTotal - totalCost), vatRate };
}
function itemsOf(quote: Row) { return rowsOf('QuoteItem').filter(row => refersTo(row.quote, quote, 'code')).map(row => ({ lineTotal: num(row.lineTotal), listTotal: money(num(row.quantity) * num(row.unitPrice)), lineCost: num(row.lineCost) })); }
function recalcQuote(reference: unknown): void {
  const quote = relatedRow('Quote', reference, 'code'); if (!quote) return;
  const totals = quoteTotals(itemsOf(quote), quote);
  saveRow('Quote', { ...quote, listTotal: totals.listTotal, lineDiscountTotal: totals.lineDiscountTotal, netTotal: totals.netTotal, vatAmount: totals.vatAmount, grandTotal: totals.grandTotal, grossProfit: totals.grossProfit, vatRate: totals.vatRate });
}
function lineAmounts(input: Values): Values {
  const product = relatedRow('Product', input.product, 'name');
  const unitPrice = num(input.unitPrice) > 0 ? num(input.unitPrice) : num(product?.listPrice);
  if (unitPrice <= 0) throw new DomainRepositoryError('BAD_REQUEST', 'Birim fiyat girin ya da satış fiyatı tanımlı bir ürün seçin.');
  const quantity = num(input.quantity);
  const lineTotal = money(quantity * unitPrice * (1 - num(input.lineDiscountRate) / 100));
  return { ...input, unitPrice, lineTotal, lineCost: money(quantity * num(product?.costPrice)) };
}
/** Aynı source_type + source_id için tek cari hareket: varsa günceller, yoksa ekler. */
function postTransaction(customerRef: unknown, sourceType: string, sourceId: string, transactionType: 'borc' | 'alacak', amount: number, description: string, actor: DomainActor): void {
  const customer = relatedRow('Customer', customerRef, 'name'); if (!customer || amount <= 0) return;
  const existing = rowsOf('CustomerTransaction').find(row => text(row.sourceType) === sourceType && text(row.sourceId) === sourceId);
  const data = { customer: customer.id, sourceType, sourceId, transactionType, amount: money(amount), description, transactionDate: today() };
  if (existing) saveRow('CustomerTransaction', { ...existing, ...data }); else addRow('CustomerTransaction', data, actor);
}

export const businessRules: BusinessRules = {
  beforeCreate(input, context) {
    if (context.entity === 'QuoteItem') return lineAmounts(input);
    if (context.entity === 'Quote') {
      const parent = relatedRow('Quote', input.revisionOf, 'code');
      const vatRate = input.vatRate === undefined || input.vatRate === null || input.vatRate === '' ? DEFAULT_VAT_RATE : num(input.vatRate);
      return { ...input, vatRate, revisionNo: parent ? num(parent.revisionNo) + 1 : 0, listTotal: 0, lineDiscountTotal: 0, netTotal: 0, vatAmount: 0, grandTotal: 0, grossProfit: 0 };
    }
    if (context.entity === 'CustomerTransaction') {
      const clash = rowsOf('CustomerTransaction').find(row => text(row.sourceType) === text(input.sourceType) && text(row.sourceId) === text(input.sourceId));
      if (clash) throw new DomainRepositoryError('BAD_REQUEST', `Aynı kaynak için zaten bir cari hareket var (${text(input.sourceType)} / ${text(input.sourceId)}, ${text(clash.code)}).`);
      return input;
    }
    if (context.entity === 'Receipt') {
      const quote = relatedRow('Quote', input.quote, 'code');
      if (quote && !['Onaylandı', 'Siparişe dönüştü'].includes(text(quote.status))) throw new DomainRepositoryError('BAD_REQUEST', `Makbuz yalnızca onaylı bir teklife kesilebilir (${text(quote.code)}: ${text(quote.status)}).`);
      return { ...input, ...(quote && !input.customer ? { customer: quote.customer } : {}) };
    }
    if (context.entity === 'Contract') {
      const quote = relatedRow('Quote', input.quote, 'code');
      return { ...input, amount: money(num(quote?.grandTotal) - num(input.specialDiscount)), ...(quote && !input.customer ? { customer: quote.customer } : {}) };
    }
    return input;
  },
  afterCreate(record, context) {
    const row = record as Row;
    if (context.entity === 'QuoteItem') { recalcQuote(row.quote); return; }
    if (context.entity === 'Receipt') postTransaction(row.customer, 'tahsilat', String(row.code ?? row.id), 'alacak', num(row.amount) + num(row.specialDiscount), `Tahsilat ${text(row.code)} (${text(row.method)})`, context.actor);
    if (context.entity === 'Quote' && row.revisionOf) {
      // Revizyon: eski teklifin kalemleri yeni sürüme kopyalanır, eski sürüm dokunulmadan kalır.
      const parent = relatedRow('Quote', row.revisionOf, 'code'); if (!parent) return;
      for (const item of rowsOf('QuoteItem').filter(item => refersTo(item.quote, parent, 'code'))) {
        const { id, lineTitle, ...rest } = item; void id; void lineTitle;
        addRow('QuoteItem', { ...rest, quote: row.id, lineTitle: `KLM-R${num(row.revisionNo)}-${String(rowsOf('QuoteItem').length + 1).padStart(4, '0')}` }, context.actor);
      }
      recalcQuote(row.id);
    }
  },
  beforeUpdate(input, context) {
    if (context.entity === 'QuoteItem' && (input.quantity !== undefined || input.unitPrice !== undefined || input.lineDiscountRate !== undefined || input.product !== undefined)) {
      return lineAmounts({ ...(context.record ?? {}), ...input });
    }
    if (context.entity === 'Quote') {
      const current = (context.record ?? {}) as Row;
      if (['Onaylandı', 'Siparişe dönüştü'].includes(text(current.status)) && ['generalDiscountRate', 'cashDiscountRate', 'extraDiscount', 'vatRate'].some(key => input[key] !== undefined && input[key] !== current[key])) {
        throw new DomainRepositoryError('BAD_REQUEST', 'Onaylı teklifin iskontoları değiştirilemez; "Revize et" ile yeni sürüm oluşturun.');
      }
      const merged = { ...current, ...input };
      const totals = quoteTotals(itemsOf(current), merged);
      return { ...input, listTotal: totals.listTotal, lineDiscountTotal: totals.lineDiscountTotal, netTotal: totals.netTotal, vatAmount: totals.vatAmount, grandTotal: totals.grandTotal, grossProfit: totals.grossProfit };
    }
    if (context.entity === 'Contract' && input.specialDiscount !== undefined) {
      const current = (context.record ?? {}) as Row; const quote = relatedRow('Quote', current.quote, 'code');
      return { ...input, amount: money(num(quote?.grandTotal) - num(input.specialDiscount)) };
    }
    return input;
  },
  afterUpdate(record, context) {
    if (context.entity === 'QuoteItem') recalcQuote((record as Row).quote);
    return undefined;
  },
  afterDelete(record, context) {
    if (context.entity === 'QuoteItem') recalcQuote((record as Row).quote);
  },
  beforeTransition(context) {
    if (context.entity === 'Quote' && context.to === 'Onaylandı') {
      const quote = context.record as Row | undefined;
      if (quote && itemsOf(quote).length === 0) throw new DomainRepositoryError('BAD_REQUEST', 'Kalemi olmayan teklif onaylanamaz.');
    }
  },
  afterTransition(record, context) {
    const row = record as Row;
    if (context.entity === 'Quote') {
      if (text(row.status) === 'Onaylandı') {
        recalcQuote(row.id);
        const fresh = relatedRow('Quote', row.id, 'code') ?? row;
        if (!rowsOf('Contract').some(contract => refersTo(contract.quote, fresh, 'code'))) {
          addRow('Contract', { quote: fresh.id, customer: fresh.customer, contractDate: today(), amount: num(fresh.grandTotal), specialDiscount: 0, paymentTerms: 'Peşin', status: 'Hazırlandı', notes: `${text(fresh.code)} onayından otomatik oluşturuldu.`, code: `SZ-${today().slice(0, 4)}-${rowsOf('Contract').length + 1}` }, context.actor);
        }
        postTransaction(fresh.customer, 'teklif', String(fresh.code ?? fresh.id), 'borc', num(fresh.grandTotal), `Teklif ${text(fresh.code)} onaylandı`, context.actor);
      }
      if (text(row.status) === 'Geri alındı' || text(row.status) === 'İptal') {
        const posted = rowsOf('CustomerTransaction').find(t => text(t.sourceType) === 'teklif' && text(t.sourceId) === String(row.code ?? row.id));
        if (posted) postTransaction(row.customer, 'teklif-iptal', String(row.code ?? row.id), 'alacak', num(posted.amount), `Teklif ${text(row.code)} geri alındı (geri_alindi)`, context.actor);
      }
    }
    if (context.entity === 'Receipt' && text(row.status) === 'İptal') {
      postTransaction(row.customer, 'tahsilat-iptal', String(row.code ?? row.id), 'borc', num(row.amount) + num(row.specialDiscount), `Makbuz ${text(row.code)} iptal edildi`, context.actor);
    }
  },
};
export default businessRules;
