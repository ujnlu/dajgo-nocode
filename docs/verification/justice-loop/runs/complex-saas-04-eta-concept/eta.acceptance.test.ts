// ETA-CONCEPT kabul testleri — isteğin kendi cümlelerinin çalıştırılabilir hali.
import { afterEach, beforeEach, describe, expect, it } from 'vitest';
import { domainRepository } from './repository';
import { domainDatabase } from './database';
import type { DomainActor } from './types';

const owner: DomainActor = { id: 'acc-owner', role: 'owner' };
const sales: DomainActor = { id: 'acc-sales', role: 'sales' };
const finance: DomainActor = { id: 'acc-finance', role: 'finance' };
const rowsOf = (entity: string) => (domainDatabase.prepare('SELECT id, data FROM manus_records WHERE entity = ?').all(entity) as { id: string; data: string }[])
  .map(row => ({ id: row.id, ...(JSON.parse(row.data) as Record<string, unknown>) }));
const v = (row: { version?: unknown }) => row.version as unknown as number;
const supplier = () => domainRepository.create('Supplier', { name: 'Test Tedarikçi', phone: '+905321234567' }, owner);
const product = (over: Record<string, unknown> = {}) => domainRepository.create('Product', { name: 'Test Ürün', productGroup: 'Mobilya', supplier: supplier().id, unit: 'Adet', listPrice: 1000, costPrice: 600, ...over }, owner);
const customer = () => domainRepository.create('Customer', { name: 'Test Müşteri', phone: '+905301234567' }, sales);
const quote = (c: string, over: Record<string, unknown> = {}) => domainRepository.create('Quote', { customer: c, title: 'Test teklif', kind: 'Aktif', quoteDate: '2026-09-06', status: 'Taslak', ...over }, sales);

describe('eta-concept acceptance', () => {
  beforeEach(() => { domainDatabase.exec('SAVEPOINT acceptance'); });
  afterEach(() => { domainDatabase.exec('ROLLBACK TO acceptance'); domainDatabase.exec('RELEASE acceptance'); });

  it('a quote line takes the product list price, and totals follow line → general → cash → extra discount with 10% VAT and gross profit', () => {
    const p = product(); const c = customer();
    const q = quote(c.id, { generalDiscountRate: 10, cashDiscountRate: 5, extraDiscount: 50 });
    expect(q.vatRate).toBe(10); expect(q.code).toMatch(/^ETA-\d{6}-\d{4}$/u);
    const item = domainRepository.create('QuoteItem', { quote: q.id, product: p.id, quantity: 2, lineDiscountRate: 20 }, sales);
    expect(item.unitPrice).toBe(1000); expect(item.lineTotal).toBe(1600); expect(item.lineCost).toBe(1200);
    const fresh = domainRepository.get('Quote', q.id, sales);
    expect(fresh.listTotal).toBe(2000); expect(fresh.lineDiscountTotal).toBe(400);
    // 1600 → −10% = 1440 → −5% = 1368 → −50 = 1318; KDV %10 = 131.8; toplam 1449.8; kâr 1318 − 1200 = 118
    expect(fresh.netTotal).toBe(1318); expect(fresh.vatAmount).toBe(131.8); expect(fresh.grandTotal).toBe(1449.8); expect(fresh.grossProfit).toBe(118);
  });

  it('approval creates the SZ-YYYY-X contract and posts a borc transaction; withdrawal (geri_alindi) posts the reversing alacak and keeps the receipt', () => {
    const p = product(); const c = customer(); const q = quote(c.id);
    expect(() => domainRepository.transition('Quote', q.id, 'Onaylandı', v(q), sales)).toThrow();
    domainRepository.create('QuoteItem', { quote: q.id, product: p.id, quantity: 3 }, sales);
    const draft = domainRepository.get('Quote', q.id, sales);
    const approved = domainRepository.transition('Quote', q.id, 'Onaylandı', v(draft), sales);
    expect(approved.status).toBe('Onaylandı');
    const contract = rowsOf('Contract').find(row => row.quote === q.id);
    expect(String(contract?.code)).toMatch(/^SZ-\d{4}-\d+$/u); expect(contract?.amount).toBe(3300);
    const debit = rowsOf('CustomerTransaction').find(row => row.sourceType === 'teklif' && row.sourceId === approved.code);
    expect(debit?.transactionType).toBe('borc'); expect(debit?.amount).toBe(3300);
    const receipt = domainRepository.create('Receipt', { quote: q.id, customer: c.id, amount: 1100, installment: '1/3', paidOn: '2026-09-06', method: 'Nakit', status: 'Kaydedildi' }, finance);
    const credit = rowsOf('CustomerTransaction').find(row => row.sourceType === 'tahsilat' && row.sourceId === receipt.code);
    expect(credit?.transactionType).toBe('alacak'); expect(credit?.amount).toBe(1100);
    const ordered = domainRepository.transition('Quote', q.id, 'Siparişe dönüştü', v(approved), sales);
    const withdrawn = domainRepository.transition('Quote', q.id, 'Geri alındı', v(ordered), owner, { withdrawReason: 'Müşteri vazgeçti' });
    expect(withdrawn.status).toBe('Geri alındı');
    expect(rowsOf('CustomerTransaction').some(row => row.sourceType === 'teklif-iptal' && row.sourceId === approved.code && row.transactionType === 'alacak' && row.amount === 3300)).toBe(true);
    expect(rowsOf('Receipt').some(row => row.id === receipt.id)).toBe(true);
    expect(() => domainRepository.transition('Quote', q.id, 'Geri alındı', v(ordered), sales)).toThrow();
  });

  it('customer transactions are unique per source_type + source_id, and the customer balance is borc − alacak', () => {
    const c = customer();
    domainRepository.create('CustomerTransaction', { customer: c.id, sourceType: 'manuel', sourceId: 'MAN-1', transactionType: 'borc', amount: 500, transactionDate: '2026-09-06' }, finance);
    expect(() => domainRepository.create('CustomerTransaction', { customer: c.id, sourceType: 'manuel', sourceId: 'MAN-1', transactionType: 'borc', amount: 500, transactionDate: '2026-09-06' }, finance)).toThrow();
    domainRepository.create('CustomerTransaction', { customer: c.id, sourceType: 'manuel', sourceId: 'MAN-2', transactionType: 'alacak', amount: 120, transactionDate: '2026-09-06' }, finance);
    const fresh = domainRepository.get('Customer', c.id, finance);
    expect(fresh.debitTotal).toBe(500); expect(fresh.creditTotal).toBe(120); expect(fresh.balance).toBe(380);
  });

  it('revising a quote creates a new number, copies the lines and leaves the old version untouched; approved discounts are frozen', () => {
    const p = product(); const c = customer(); const q = quote(c.id, { generalDiscountRate: 5 });
    domainRepository.create('QuoteItem', { quote: q.id, product: p.id, quantity: 2 }, sales);
    const before = domainRepository.get('Quote', q.id, sales);
    domainRepository.runAction('Quote', q.id, 'revise', v(before), sales);
    const revision = rowsOf('Quote').find(row => row.revisionOf === q.id);
    expect(revision).toBeTruthy(); expect(revision?.code).not.toBe(before.code); expect(revision?.revisionNo).toBe(1); expect(revision?.status).toBe('Taslak');
    expect(rowsOf('QuoteItem').filter(row => row.quote === revision?.id).length).toBe(1);
    expect(rowsOf('Quote').find(row => row.id === q.id)?.status).toBe('Taslak');
    const approved = domainRepository.transition('Quote', q.id, 'Onaylandı', v(before), sales);
    expect(() => domainRepository.update('Quote', q.id, { generalDiscountRate: 20 }, v(approved), sales)).toThrow();
  });
});
