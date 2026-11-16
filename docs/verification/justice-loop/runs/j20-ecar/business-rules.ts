// Cotações ECar 的业务规则：契约表达不了的那部分。
//   1. 报价项目缺城市 / 车牌 / 供应商 / 报价日期时，从所属报价单带下来（按城市隔离靠这一步）。
//   2. 计算器：类别决定目标利润率（轮胎 20%、其他 30%）；建议售价缺省 = 成本 ÷ (1 − 目标利润率)
//      + 固定成本分摊；折扣基于售价；单价、总价、Margem Ecar、利润率全部重算；批准价值缺省 = 单价。
//   3. 报价项目：销售价低于成本拒绝（契约 validation 也有一份，这里是同一条的服务端硬保证）。
import type { MutationAuthorizationContext } from './mutation-authorization';
import { domainDatabase } from './database';
import { DomainRepositoryError } from './error';
import type { DomainActor, StoredDomainRecord } from './types';
import type { ScheduledJob } from './scheduled-job-types';
export type { ScheduledJob } from './scheduled-job-types';
export { DomainRepositoryError };

export type BusinessRuleContext = { readonly entity: string; readonly actor: DomainActor; readonly record?: StoredDomainRecord; readonly to?: string; readonly values?: Readonly<Record<string, unknown>> };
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
function rowsOf(entity: string): Row[] {
  const rows = domainDatabase.prepare('SELECT id, data FROM manus_records WHERE entity = ?').all(entity) as readonly { id: string; data: string }[];
  return rows.map(row => ({ ...(JSON.parse(row.data) as Record<string, unknown>), id: row.id }));
}
// 关系值两个键都认：种子写的是主字段值，表单写的是 id。少认一个，规则就对一半的记录失效。
function relatedRow(entity: string, reference: unknown, primaryField: string): Row | null {
  if (typeof reference !== 'string' || reference === '') return null;
  for (const row of rowsOf(entity)) if (row.id === reference || row[primaryField] === reference) return row;
  return null;
}
const num = (value: unknown): number => { const n = typeof value === 'number' ? value : Number(String(value ?? '').replace(/[,\s]/g, '')); return Number.isFinite(n) ? n : 0; };
const money = (value: number): number => Math.round(value * 100) / 100;
const blank = (value: unknown): boolean => value === undefined || value === null || value === '';

const TARGET_MARGIN: Readonly<Record<string, number>> = { 轮胎: 20, 其他: 30 };

/** 计算器一条推演的全部派生值，从它自己的输入算出。 */
function settleScenario(all: Values): Values {
  const category = String(all.category ?? '其他');
  const targetMarginPct = TARGET_MARGIN[category] ?? 30;
  const quantity = Math.max(1, Math.floor(num(all.quantity) || 1));
  const cost = num(all.cost);
  const fixedShare = num(all.fixedCost) / quantity;
  // 综合费用率缺省 20%（含税、固定成本等），是请求写明的口径。
  if (blank(all.taxRatePct)) all.taxRatePct = 20;
  const taxRate = num(all.taxRatePct) / 100;
  const discount = num(all.discountPct) / 100;
  // 建议售价缺省：按目标利润率反推（净利 = 售价 − 成本 − 税 − 分摊固定成本），可编辑。
  // 最低建议价值：按目标利润率反推的那个数，建议售价缺省取它，也可以往上改。
  const minSuggested = money((cost + fixedShare) / Math.max(0.01, 1 - targetMarginPct / 100 - taxRate));
  const suggested = blank(all.suggestedPrice) ? minSuggested : num(all.suggestedPrice);
  const unitPrice = money(suggested * (1 - discount));
  const totalPrice = money(unitPrice * quantity);
  const tax = unitPrice * taxRate;
  const marginEcar = money((unitPrice - cost - tax - fixedShare) * quantity);
  const marginPct = unitPrice > 0 ? Math.round(((unitPrice - cost - tax - fixedShare) / unitPrice) * 1000) / 10 : 0;
  return {
    ...all, targetMarginPct, quantity, taxRatePct: num(all.taxRatePct), minSuggestedPrice: minSuggested, suggestedPrice: suggested, unitPrice, totalPrice, marginEcar, marginPct,
    approvedPrice: blank(all.approvedPrice) ? unitPrice : num(all.approvedPrice),
  };
}

function inheritFromQuote(input: Values, context: BusinessRuleContext): Values {
  const all = { ...(context.record ?? {}), ...input };
  const quote = relatedRow('Quote', all.quote, 'number');
  if (!quote) throw new DomainRepositoryError('BAD_REQUEST', `找不到报价单 ${String(all.quote ?? '')}`);
  const next: Values = { ...input };
  if (blank(all.city)) next.city = quote.city;
  if (blank(all.plate)) next.plate = quote.plate;
  if (blank(all.supplier)) next.supplier = quote.supplier;
  if (blank(all.quoteDate)) next.quoteDate = quote.quoteDate;
  if (blank(all.quantity)) next.quantity = 1;
  // 运费、税缺省为 0：formula 遇到空操作数会把净利润整格留空，一条没填运费的零件就没有利润率。
  if (blank(all.freight)) next.freight = 0;
  if (blank(all.tax)) next.tax = 0;
  if (num(all.salePrice) < num(all.cost)) throw new DomainRepositoryError('BAD_REQUEST', '销售价不得低于成本');
  return next;
}

export const businessRules: BusinessRules = {
  beforeCreate(input, context) {
    if (context.entity === 'QuoteItem') return inheritFromQuote(input, context);
    if (context.entity === 'CalculatorScenario') return settleScenario({ ...input });
    return undefined;
  },
  beforeUpdate(input, context) {
    if (context.entity === 'QuoteItem') return inheritFromQuote(input, context);
    if (context.entity === 'CalculatorScenario') {
      const all = { ...(context.record ?? {}), ...input };
      // 改了类别或成本而没改建议售价：建议售价按新目标重算；直接编辑建议售价则尊重它。
      const touchedInputs = ['category', 'cost', 'fixedCost', 'taxRatePct', 'quantity'].some(key => key in input);
      if (touchedInputs && !('suggestedPrice' in input)) all.suggestedPrice = '';
      const settled = settleScenario(all);
      const next: Values = { ...input };
      for (const key of ['targetMarginPct', 'quantity', 'taxRatePct', 'minSuggestedPrice', 'suggestedPrice', 'unitPrice', 'totalPrice', 'marginEcar', 'marginPct', 'approvedPrice']) next[key] = settled[key];
      return next;
    }
    return undefined;
  },
};
