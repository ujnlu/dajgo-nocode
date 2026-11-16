import { afterEach, beforeEach, describe, expect, it } from 'vitest';
import { domainRepository } from './repository';
import { domainDatabase } from './database';
import type { DomainActor } from './types';

const admin: DomainActor = { id: 'rules-admin', role: 'admin' };
const read = (entity: string, id: string) => domainRepository.get(entity, id, admin) as Record<string, unknown>;
const num = (value: unknown) => Number(value);

describe('Cotações ECar 业务规则', () => {
  beforeEach(() => { domainDatabase.exec('SAVEPOINT ecar'); });
  afterEach(() => { domainDatabase.exec('ROLLBACK TO SAVEPOINT ecar'); domainDatabase.exec('RELEASE SAVEPOINT ecar'); });

  it('计算器：类别决定目标利润率，单价/总价/Margem Ecar/利润率全部自动算出，批准价值留空时取单价', () => {
    const tyre = domainRepository.create('CalculatorScenario', { title: '测试 · 轮胎', category: '轮胎', quantity: 4, cost: 380, fixedCost: 60, taxRatePct: 20, discountPct: 0 }, admin);
    expect(num(tyre.targetMarginPct)).toBe(20);
    // 建议售价 = (成本 + 固定成本分摊) ÷ (1 − 目标利润率 − 综合费用率) = 395 ÷ 0.6
    expect(num(tyre.suggestedPrice)).toBeCloseTo(658.33, 1);
    expect(num(tyre.unitPrice)).toBeCloseTo(658.33, 1);
    expect(num(tyre.totalPrice)).toBeCloseTo(2633.33, 1);
    expect(num(tyre.marginPct)).toBeCloseTo(20, 0);
    expect(num(tyre.approvedPrice)).toBeCloseTo(num(tyre.unitPrice), 2);
    const other = domainRepository.create('CalculatorScenario', { title: '测试 · 其他', category: '其他', quantity: 1, cost: 100, taxRatePct: 20 }, admin);
    expect(num(other.targetMarginPct)).toBe(30);
    expect(num(other.marginPct)).toBeCloseTo(30, 0);
  });

  it('计算器联动：改数量总价跟着动；折扣按售价算；建议售价可编辑；Margem Ecar 只读、批准价值可编辑', () => {
    const row = domainRepository.create('CalculatorScenario', { title: '测试 · 联动', category: '其他', quantity: 1, cost: 100, taxRatePct: 20, discountPct: 10 }, admin);
    const unit = num(row.unitPrice);
    expect(unit).toBeCloseTo(num(row.suggestedPrice) * 0.9, 2);
    const more = domainRepository.update('CalculatorScenario', row.id, { quantity: 3 }, row.version, admin);
    expect(num(more.totalPrice)).toBeCloseTo(num(more.unitPrice) * 3, 2);
    const edited = domainRepository.update('CalculatorScenario', row.id, { suggestedPrice: 300 }, more.version, admin);
    expect(num(edited.unitPrice)).toBeCloseTo(270, 2);
    // Margem Ecar 是派生列：直接写入不生效，读回仍是重算的值。
    const computed = num(edited.marginEcar);
    const tampered = domainRepository.update('CalculatorScenario', row.id, { marginEcar: 1 }, edited.version, admin);
    expect(num(read('CalculatorScenario', row.id).marginEcar)).toBeCloseTo(computed, 2);
    const approved = domainRepository.update('CalculatorScenario', row.id, { approvedPrice: 250 }, tampered.version, admin);
    expect(num(approved.approvedPrice)).toBe(250);
    expect(num(read('CalculatorScenario', row.id).approvedPrice)).toBe(250);
  });

  it('报价项目：从报价单继承城市/车牌/供应商/日期；销售价低于成本被拒绝且不落库', () => {
    const supplier = domainRepository.create('Supplier', { name: '测试供应商', city: 'Piracicaba' }, admin);
    const quote = domainRepository.create('Quote', { city: 'Piracicaba', supplier: supplier.id, plate: 'TST1A23', quoteDate: '2026-09-06' }, admin);
    const item = domainRepository.create('QuoteItem', { code: 'TST-1', description: '测试零件', quote: quote.id, quantity: 1, cost: 100, salePrice: 150 }, admin);
    expect(item.city).toBe('Piracicaba');
    expect(item.plate).toBe('TST1A23');
    expect(num(read('QuoteItem', item.id).netProfit)).toBeCloseTo(50, 2);
    const before = domainRepository.list('QuoteItem', admin).length;
    expect(() => domainRepository.create('QuoteItem', { code: 'TST-2', description: '亏本零件', quote: quote.id, quantity: 1, cost: 100, salePrice: 90 }, admin)).toThrow(/销售价不得低于成本/);
    expect(domainRepository.list('QuoteItem', admin).length).toBe(before);
  });
});
