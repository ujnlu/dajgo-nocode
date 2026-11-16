// KantarERP 验收测试 —— 请求原句的可执行判据。
import { afterEach, beforeEach, describe, expect, it } from 'vitest';
import { domainRepository } from './repository';
import { domainDatabase } from './database';
import type { DomainActor } from './types';

const admin: DomainActor = { id: 'acc-admin', role: 'admin' };
const accountant: DomainActor = { id: 'acc-accountant', role: 'accountant' };
const rowsOf = (entity: string) => (domainDatabase.prepare('SELECT id, data FROM manus_records WHERE entity = ?').all(entity) as { id: string; data: string }[])
  .map(row => ({ id: row.id, ...(JSON.parse(row.data) as Record<string, unknown>) }));
const v = (row: { version?: unknown }) => row.version as unknown as number;
const material = (over: Record<string, unknown> = {}) => domainRepository.create('Material', { name: '测试碎石', unit: '吨', stockQty: 100, minStock: 10, basePrice: 400, ...over }, admin);
const account = (over: Record<string, unknown> = {}) => domainRepository.create('Account', { name: '测试客户', kind: '客户', status: '活跃', creditLimit: 10000, balance: 0, ...over }, admin);

describe('kantar acceptance', () => {
  beforeEach(() => { domainDatabase.exec('SAVEPOINT acceptance'); });
  afterEach(() => { domainDatabase.exec('ROLLBACK TO acceptance'); domainDatabase.exec('RELEASE acceptance'); });

  it('a waybill prices itself from the price list (customer agreement over general over base price) and amount = quantity × unit price', () => {
    const m = material(); const a = account(); const other = account({ name: '另一客户' });
    domainRepository.create('PriceList', { title: '通用价', material: m.id, unitPrice: 380, tier: '通用', validFrom: '2026-01-01' }, admin);
    domainRepository.create('PriceList', { title: '协议价', material: m.id, account: a.id, unitPrice: 350, tier: '协议价', validFrom: '2026-01-01' }, admin);
    const agreed = domainRepository.create('Waybill', { account: a.id, material: m.id, quantity: 10, shipDate: '2026-09-06', status: '草稿' }, admin);
    expect(agreed.unitPrice).toBe(350); expect(agreed.amount).toBe(3500);
    const general = domainRepository.create('Waybill', { account: other.id, material: m.id, quantity: 4, shipDate: '2026-09-06', status: '草稿' }, admin);
    expect(general.unitPrice).toBe(380); expect(general.amount).toBe(1520);
    const bare = material({ name: '无价物料' });
    const base = domainRepository.create('Waybill', { account: a.id, material: bare.id, quantity: 2, shipDate: '2026-09-06', status: '草稿' }, admin);
    expect(base.unitPrice).toBe(400); expect(base.amount).toBe(800);
    const stopped = account({ name: '停用客户', status: '停用' });
    expect(() => domainRepository.create('Waybill', { account: stopped.id, material: m.id, quantity: 1, shipDate: '2026-09-06', status: '草稿' }, admin)).toThrow();
  });

  it('an invoice computes VAT and total; a payment cannot exceed what is still outstanding; the invoice turns paid once fully collected', () => {
    const a = account();
    const invoice = domainRepository.create('Invoice', { account: a.id, netAmount: 1000, vatRate: '20', issueDate: '2026-09-01', status: '草稿' }, accountant);
    expect(invoice.vatAmount).toBe(200); expect(invoice.total).toBe(1200);
    const sent = domainRepository.transition('Invoice', invoice.id, '已发送', v(invoice), accountant);
    expect(sent.status).toBe('已发送');
    expect(String(rowsOf('Invoice').find(row => row.id === invoice.id)?.netteFaturaRef)).toMatch(/^NF-/u);
    expect(() => domainRepository.create('Payment', { account: a.id, invoice: invoice.id, amount: 1300, method: '现金', paidOn: '2026-09-02', status: '待核对' }, accountant)).toThrow();
    const first = domainRepository.create('Payment', { account: a.id, invoice: invoice.id, amount: 700, method: '银行转账', paidOn: '2026-09-02', status: '待核对' }, accountant);
    expect(() => domainRepository.transition('Invoice', invoice.id, '已支付', v(sent), accountant)).toThrow();
    const second = domainRepository.create('Payment', { account: a.id, invoice: invoice.id, amount: 500, method: '银行转账', paidOn: '2026-09-03', status: '待核对' }, accountant);
    domainRepository.transition('Payment', first.id, '已确认', v(first), accountant);
    domainRepository.transition('Payment', second.id, '已确认', v(second), accountant);
    expect(rowsOf('Invoice').find(row => row.id === invoice.id)?.status).toBe('已支付');
  });

  it('a stock movement cannot take out more than the stock on hand, and each movement writes the stock back to the material', () => {
    const m = material({ stockQty: 50 });
    expect(() => domainRepository.create('StockMovement', { material: m.id, kind: '出库', quantity: 60, movedOn: '2026-09-06' }, admin)).toThrow();
    const out = domainRepository.create('StockMovement', { material: m.id, kind: '出库', quantity: 20, movedOn: '2026-09-06' }, admin);
    expect(out.stockAfter).toBe(30);
    expect(rowsOf('Material').find(row => row.id === m.id)?.stockQty).toBe(30);
    const inbound = domainRepository.create('StockMovement', { material: m.id, kind: '入库', quantity: 15, movedOn: '2026-09-06' }, admin);
    expect(inbound.stockAfter).toBe(45);
  });

  it('a royalty statement amount is tonnage × unit royalty, and a customer sees only their own account, waybills and invoices', () => {
    const firm = domainRepository.create('RodovansFirm', { name: '测试矿权公司', licenseNo: 'IR-999001', royaltyRate: 8, status: '有效' }, admin);
    const statement = domainRepository.create('RoyaltyStatement', { firm: firm.id, period: '2026-09', tonnage: 1000, unitRoyalty: 33.6, status: '草稿' }, accountant);
    expect(statement.amount).toBe(33600);
    const m = material(); const mine = account({ name: '我的公司' }); const theirs = account({ name: '别人的公司' });
    const own = domainRepository.create('Waybill', { account: mine.id, material: m.id, quantity: 5, unitPrice: 100, shipDate: '2026-09-06', status: '草稿' }, admin);
    const foreign = domainRepository.create('Waybill', { account: theirs.id, material: m.id, quantity: 5, unitPrice: 100, shipDate: '2026-09-06', status: '草稿' }, admin);
    const customer: DomainActor = { id: 'acc-customer', role: 'customer', subjectId: mine.id, subjectEntity: 'Account' };
    const seen = domainRepository.list('Waybill', customer).map(row => row.id);
    expect(seen).toContain(own.id); expect(seen).not.toContain(foreign.id);
    expect(domainRepository.list('Account', customer).map(row => row.id)).toEqual([mine.id]);
    expect(() => domainRepository.get('Waybill', foreign.id, customer)).toThrow();
    expect(() => domainRepository.create('Waybill', { account: mine.id, material: m.id, quantity: 1, unitPrice: 100, shipDate: '2026-09-06', status: '草稿' }, customer)).toThrow();
    const rodovans: DomainActor = { id: 'acc-rod', role: 'rodovans', subjectId: firm.id, subjectEntity: 'RodovansFirm' };
    expect(domainRepository.list('RoyaltyStatement', rodovans).map(row => row.id)).toEqual([statement.id]);
    expect(domainRepository.list('RodovansFirm', rodovans).map(row => row.id)).toEqual([firm.id]);
  });
});
