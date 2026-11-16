// 五金店 POS 自己的规则,契约说不出来的那几条:
//   1. 销售/报价:单价留空取产品不含税价;小计 = 数量 × 单价,税额 = 小计 × 16%,合计 = 小计 + 税额。
//   2. 销售必须挂在一个「开启」的现金抽屉上;销售扣库存,库存不够拒绝;取消销售退回库存。
//   3. 报价「转换为销售」:在当前开启的抽屉下自动生成一条来源为「报价转换」的销售(没有开启的抽屉则拒绝)。
//   4. 现金抽屉:同一时间只能有一个开启;关闭(Cerrar Caja)时算应有金额 = 开启金额 + 销售合计(含报价转换),
//      差异 = 实际 − 应有,不一致时在结账说明里提示;报价转换销售的数量与合计单独登记。
//   5. 采购入库后库存增加。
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
export const TAX_RATE = 0.16;

export function saleAmounts(quantity: number, unitPrice: number): { subtotal: number; tax: number; total: number } {
  const subtotal = money(quantity * unitPrice); const tax = money(subtotal * TAX_RATE);
  return { subtotal, tax, total: money(subtotal + tax) };
}
const productOf = (reference: unknown): Row | null => relatedRow('Product', reference, 'name');
const registerOf = (reference: unknown): Row | null => relatedRow('CashRegister', reference, 'code');
const openRegister = (): Row | null => rowsOf('CashRegister').find(row => text(row.status) === '开启') ?? null;
const refersTo = (value: unknown, row: Row, primaryField: string): boolean => value === row.id || value === row[primaryField];

/** 一个抽屉下的销售与报价转换销售:数量、合计。 */
export function registerFigures(register: Row): { salesCount: number; salesTotal: number; convertedCount: number; convertedTotal: number } {
  const sales = rowsOf('Sale').filter(row => refersTo(row.cashRegister, register, 'code') && text(row.status) !== '已取消');
  const converted = sales.filter(row => text(row.source) === '报价转换');
  return { salesCount: sales.length, salesTotal: money(sales.reduce((sum, row) => sum + num(row.total), 0)),
    convertedCount: converted.length, convertedTotal: money(converted.reduce((sum, row) => sum + num(row.total), 0)) };
}
function refreshRegister(register: Row): void {
  const figures = registerFigures(register);
  saveRow('CashRegister', { ...register, convertedCount: figures.convertedCount, convertedTotal: figures.convertedTotal,
    expectedAmount: money(num(register.openingAmount) + figures.salesTotal) });
}
function moveStock(productRef: unknown, delta: number, refuseBelowZero: boolean): void {
  const product = productOf(productRef); if (!product) return;
  const after = num(product.stock) + delta;
  if (refuseBelowZero && after < 0) throw new DomainRepositoryError('BAD_REQUEST', `「${text(product.name)}」库存 ${num(product.stock)} 不足，无法售出 ${-delta}。`);
  saveRow('Product', { ...product, stock: after });
}

export const businessRules: BusinessRules = {
  beforeCreate(input, context) {
    if (context.entity === 'Sale' || context.entity === 'Quote') {
      const product = productOf(input.product);
      const unitPrice = num(input.unitPrice) > 0 ? num(input.unitPrice) : num(product?.unitPrice);
      if (unitPrice <= 0) throw new DomainRepositoryError('BAD_REQUEST', '请填写不含税单价，或选择一个有定价的产品。');
      const amounts = saleAmounts(num(input.quantity), unitPrice);
      if (context.entity === 'Quote') return { ...input, unitPrice, total: amounts.total };
      const register = registerOf(input.cashRegister);
      if (!register || text(register.status) !== '开启') throw new DomainRepositoryError('BAD_REQUEST', '销售必须记在一个开启中的现金抽屉（Caja）上，请先 Abrir Caja。');
      if (product && num(product.stock) < num(input.quantity)) throw new DomainRepositoryError('BAD_REQUEST', `「${text(product.name)}」库存 ${num(product.stock)} 不足，无法售出 ${num(input.quantity)}。`);
      return { ...input, unitPrice, ...amounts, source: text(input.source) || '直接销售' };
    }
    if (context.entity === 'CashRegister') {
      const open = openRegister();
      if (open) throw new DomainRepositoryError('BAD_REQUEST', `现金抽屉 ${text(open.code)} 仍在开启中，请先 Cerrar Caja 再开启新的。`);
      return { ...input, status: '开启', convertedCount: 0, convertedTotal: 0, expectedAmount: money(num(input.openingAmount)) };
    }
    if (context.entity === 'Purchase') {
      if (num(input.quantity) < 1) throw new DomainRepositoryError('BAD_REQUEST', '采购数量至少为 1；一键补货时请先给产品填写最低库存。');
      return { ...input, total: money(num(input.quantity) * num(input.unitCost)), orderedOn: text(input.orderedOn) || new Date().toISOString().slice(0, 10) };
    }
    return input;
  },
  afterCreate(record, context) {
    const row = record as Row;
    if (context.entity === 'Sale') {
      moveStock(row.product, -num(row.quantity), true);
      const register = registerOf(row.cashRegister); if (register) refreshRegister(register);
    }
  },
  beforeUpdate(input, context) {
    if ((context.entity === 'Sale' || context.entity === 'Quote') && (input.quantity !== undefined || input.unitPrice !== undefined)) {
      const merged = { ...(context.record ?? {}), ...input } as Row;
      const amounts = saleAmounts(num(merged.quantity), num(merged.unitPrice));
      return context.entity === 'Quote' ? { ...input, total: amounts.total } : { ...input, ...amounts };
    }
    if (context.entity === 'Purchase' && (input.quantity !== undefined || input.unitCost !== undefined)) {
      const merged = { ...(context.record ?? {}), ...input } as Row;
      return { ...input, total: money(num(merged.quantity) * num(merged.unitCost)) };
    }
    return input;
  },
  beforeTransition(context) {
    if (context.entity === 'Quote' && context.to === '已转换') {
      const quote = context.record as Row | undefined; if (!quote) return;
      if (!openRegister()) throw new DomainRepositoryError('BAD_REQUEST', '没有开启中的现金抽屉，无法把报价转换为销售，请先 Abrir Caja。');
      const product = productOf(quote.product);
      if (product && num(product.stock) < num(quote.quantity)) throw new DomainRepositoryError('BAD_REQUEST', `「${text(product.name)}」库存 ${num(product.stock)} 不足，无法转换 ${num(quote.quantity)} 件。`);
    }
    if (context.entity === 'CashRegister' && context.to === '已关闭') {
      const closing = num(context.values?.closingAmount ?? (context.record as Row | undefined)?.closingAmount);
      if (!Number.isFinite(closing) || closing < 0) throw new DomainRepositoryError('BAD_REQUEST', 'Cerrar Caja 需要输入关闭时的实际金额。');
    }
  },
  afterTransition(record, context) {
    const row = record as Row;
    if (context.entity === 'Quote' && text(row.status) === '已转换') {
      const register = openRegister(); if (!register) return;
      const amounts = saleAmounts(num(row.quantity), num(row.unitPrice));
      const sale = addRow('Sale', { cashRegister: register.id, customer: row.customer, product: row.product, quantity: num(row.quantity), unitPrice: num(row.unitPrice),
        ...amounts, source: '报价转换', quote: row.id, paidWith: '现金', soldAt: new Date().toISOString(), status: '已完成',
        code: `VTA-${new Date().toISOString().slice(0, 10).replace(/-/gu, '')}-Q${String(row.code).slice(-3)}` }, context.actor);
      moveStock(sale.product, -num(sale.quantity), false);
      refreshRegister(register);
    }
    if (context.entity === 'Sale' && text(row.status) === '已取消') {
      moveStock(row.product, num(row.quantity), false);
      const register = registerOf(row.cashRegister); if (register) refreshRegister(register);
    }
    if (context.entity === 'Purchase' && text(row.status) === '已入库') moveStock(row.product, num(row.quantity), false);
    if (context.entity === 'CashRegister' && text(row.status) === '已关闭') {
      const figures = registerFigures(row);
      const expected = money(num(row.openingAmount) + figures.salesTotal);
      const closing = num(row.closingAmount);
      const difference = money(closing - expected);
      const note = difference === 0
        ? `结账一致：开启 ${num(row.openingAmount)} + 销售 ${figures.salesTotal}（其中报价转换 ${figures.convertedCount} 笔 ${figures.convertedTotal}）= 应有 ${expected}，实际 ${closing}。`
        : `⚠ 结账不一致：应有 ${expected}（开启 ${num(row.openingAmount)} + 销售 ${figures.salesTotal}，其中报价转换 ${figures.convertedCount} 笔 ${figures.convertedTotal}），实际 ${closing}，差异 ${difference > 0 ? '+' : ''}${difference}，请核对。`;
      saveRow('CashRegister', { ...row, convertedCount: figures.convertedCount, convertedTotal: figures.convertedTotal, expectedAmount: expected, difference, closingNote: note });
    }
  },
};
export default businessRules;
