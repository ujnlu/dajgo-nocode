// 五金店 POS 验收测试 —— 请求原句的可执行判据。
import { afterEach, beforeEach, describe, expect, it } from 'vitest';
import { domainRepository } from './repository';
import { domainDatabase } from './database';
import type { DomainActor } from './types';

const admin: DomainActor = { id: 'acc-admin', role: 'admin' };
const rowsOf = (entity: string) => (domainDatabase.prepare('SELECT id, data FROM manus_records WHERE entity = ?').all(entity) as { id: string; data: string }[])
  .map(row => ({ id: row.id, ...(JSON.parse(row.data) as Record<string, unknown>) }));
const v = (row: { version?: unknown }) => row.version as unknown as number;
const closeAll = () => { for (const row of rowsOf('CashRegister').filter(r => r.status === '开启')) domainDatabase.prepare('UPDATE manus_records SET data = ? WHERE entity = ? AND id = ?').run(JSON.stringify({ ...row, id: undefined, status: '已关闭' }), 'CashRegister', row.id); };
const product = (over: Record<string, unknown> = {}) => domainRepository.create('Product', { name: '测试螺丝', category: '紧固件', unit: '盒', unitPrice: 100, stock: 50, ...over }, admin);
const openCaja = (amount = 500) => domainRepository.create('CashRegister', { openedAt: '2026-09-06T08:00:00.000Z', openingAmount: amount, status: '开启' }, admin);

describe('hardware store POS acceptance', () => {
  beforeEach(() => { domainDatabase.exec('SAVEPOINT acceptance'); closeAll(); });
  afterEach(() => { domainDatabase.exec('ROLLBACK TO acceptance'); domainDatabase.exec('RELEASE acceptance'); });

  it('a sale computes 16% tax from the product price, needs an open register, and takes stock', () => {
    const p = product();
    expect(() => domainRepository.create('Sale', { cashRegister: 'nope', product: p.id, quantity: 2, source: '直接销售', paidWith: '现金', soldAt: '2026-09-06T09:00:00.000Z', status: '已完成' }, admin)).toThrow();
    const caja = openCaja();
    const sale = domainRepository.create('Sale', { cashRegister: caja.id, product: p.id, quantity: 2, source: '直接销售', paidWith: '现金', soldAt: '2026-09-06T09:00:00.000Z', status: '已完成' }, admin);
    expect(sale.unitPrice).toBe(100); expect(sale.subtotal).toBe(200); expect(sale.tax).toBe(32); expect(sale.total).toBe(232);
    expect(rowsOf('Product').find(row => row.id === p.id)?.stock).toBe(48);
    expect(() => domainRepository.create('Sale', { cashRegister: caja.id, product: p.id, quantity: 99, source: '直接销售', paidWith: '现金', soldAt: '2026-09-06T09:00:00.000Z', status: '已完成' }, admin)).toThrow();
    expect(() => openCaja()).toThrow();
  });

  it('converting a quote creates a sale marked 报价转换 under the open register; the register counts sales and converted sales separately', () => {
    const p = product({ stock: 20 }); const caja = openCaja(300);
    const customer = domainRepository.create('Customer', { name: '测试客户', kind: '零售' }, admin);
    const quote = domainRepository.create('Quote', { customer: customer.id, product: p.id, quantity: 3, validUntil: '2026-09-30', status: '待处理' }, admin);
    expect(quote.total).toBe(348);
    domainRepository.create('Sale', { cashRegister: caja.id, product: p.id, quantity: 1, source: '直接销售', paidWith: '现金', soldAt: '2026-09-06T09:00:00.000Z', status: '已完成' }, admin);
    const converted = domainRepository.transition('Quote', quote.id, '已转换', v(quote), admin);
    expect(converted.status).toBe('已转换');
    const sale = rowsOf('Sale').find(row => row.quote === quote.id);
    expect(sale?.source).toBe('报价转换'); expect(sale?.total).toBe(348); expect(sale?.cashRegister).toBe(caja.id);
    const register = domainRepository.get('CashRegister', caja.id, admin);
    expect(register.salesCount).toBe(2); expect(register.convertedCount).toBe(1); expect(register.convertedTotal).toBe(348);
    expect(register.expectedAmount).toBe(300 + 116 + 348);
    expect(rowsOf('Product').find(row => row.id === p.id)?.stock).toBe(16);
  });

  it('Cerrar Caja compares sales + converted sales with the closing amount and records the difference', () => {
    const p = product(); const caja = openCaja(1000);
    domainRepository.create('Sale', { cashRegister: caja.id, product: p.id, quantity: 5, source: '直接销售', paidWith: '现金', soldAt: '2026-09-06T10:00:00.000Z', status: '已完成' }, admin);
    const fresh = domainRepository.get('CashRegister', caja.id, admin);
    const closed = domainRepository.transition('CashRegister', caja.id, '已关闭', v(fresh), admin, { closingAmount: 1500 });
    expect(closed.status).toBe('已关闭');
    const after = rowsOf('CashRegister').find(row => row.id === caja.id);
    expect(after?.expectedAmount).toBe(1580); expect(after?.difference).toBe(-80);
    expect(String(after?.closingNote)).toContain('不一致');
    const again = openCaja(200);
    const exact = domainRepository.transition('CashRegister', again.id, '已关闭', v(again), admin, { closingAmount: 200 });
    expect(rowsOf('CashRegister').find(row => row.id === exact.id)?.difference).toBe(0);
  });

  it('receiving a purchase adds stock; cancelling a sale returns it', () => {
    const p = product({ stock: 10 }); const supplier = domainRepository.create('Supplier', { name: '测试供应商' }, admin);
    const purchase = domainRepository.create('Purchase', { supplier: supplier.id, product: p.id, quantity: 7, unitCost: 60, orderedOn: '2026-09-01', status: '待收货' }, admin);
    expect(purchase.total).toBe(420);
    domainRepository.transition('Purchase', purchase.id, '已入库', v(purchase), admin);
    expect(rowsOf('Product').find(row => row.id === p.id)?.stock).toBe(17);
    const caja = openCaja();
    const sale = domainRepository.create('Sale', { cashRegister: caja.id, product: p.id, quantity: 4, source: '直接销售', paidWith: '银行卡', soldAt: '2026-09-06T11:00:00.000Z', status: '已完成' }, admin);
    expect(rowsOf('Product').find(row => row.id === p.id)?.stock).toBe(13);
    domainRepository.transition('Sale', sale.id, '已取消', v(sale), admin);
    expect(rowsOf('Product').find(row => row.id === p.id)?.stock).toBe(17);
    expect(domainRepository.get('CashRegister', caja.id, admin).salesTotal ?? 0).toBe(0);
  });
});
