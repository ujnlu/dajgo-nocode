import type { DomainPlan } from './types';
import { evaluateFormula } from './formula-fields.ts';
import { conditionRefusal, type TransitionCondition } from './transition-condition.ts';

type Row = Record<string, unknown>;
// `aggregate: 'count'` counts the rows that land in the period (chamados abertos por mês,
// ligações por mês); everything else sums `field`. A source that neither counts nor names a
// field used to reach `valueOf(undefined)` and 500 the whole report -- the page kept only its
// year picker, and nothing before the request said the spec was unreadable.
type Source = { key: string; entity: string; field?: string; aggregate?: 'sum' | 'count'; dateField?: string; where?: TransitionCondition[] };
export type PeriodReportSpec = {
  id: string; label: string; roles: string[]; currency: string;
  sources: Source[]; columns: { key: string; label: string; formula?: string }[];
  snapshots?: (Source & { label: string })[];
};
export function buildPeriodReport(plan: Pick<DomainPlan, 'entities'>, spec: PeriodReportSpec,
  year: number, month: number | undefined,
  reader: { list(entity: string): Row[]; get(entity: string, id: string): Row },
) {
  if (!Number.isInteger(year) || year < 1900 || year > 2200 || (month !== undefined && (!Number.isInteger(month) || month < 1 || month > 12))) throw new Error('Invalid reporting period');
  const valueOf = (entityName: string, row: Row, path: string): unknown => {
    const parts = path.split('.');
    if (parts.length > 4) throw new Error('Report field path is too deep');
    let current=row, name=entityName;
    for (const [index, part] of parts.entries()) {
      const field=plan.entities.find(entity=>entity.name===name)?.fields.find(field=>field.name===part);
      if (!field) throw new Error('Unknown report field');
      if (index===parts.length-1) return current[part];
      const relation=field.relation;
      const target=typeof relation==='string'?relation:relation && typeof relation==='object' && 'entity' in relation?String(relation.entity):null;
      if (!target) throw new Error('Report path must follow a declared relation');
      current=reader.get(target,String(current[part]));name=target;
    }
  };
  const cache=new Map<string,Row[]>();
  const rowsOf=(source:Source)=>{
    if (!cache.has(source.entity)) cache.set(source.entity,reader.list(source.entity));
    return cache.get(source.entity)!.filter(row=>(source.where??[]).every(condition=>!conditionRefusal(condition,row)));
  };
  // 一个可选金额列没填就是 0，不是「金额不可用」：一份付款记录的「其中罚金」多数行为空，
  // 此前一行为空整张月报 500，页面只剩年份选择器。仍然拒绝的是填了却不是数的值。
  const number=(value:unknown)=>{
    if (value===undefined || value===null || value==='') return 0;
    if (typeof value!=='number' || !Number.isFinite(value)) throw new Error('Report amount is unavailable');
    return Math.round(value*100);
  };
  const months=month?[month]:Array.from({length:12},(_,i)=>i+1);
  const rows=months.map(value=>({period:`${year}-${String(value).padStart(2,'0')}`,values:Object.fromEntries(spec.sources.map(source=>[source.key,0])) as Record<string,number>}));
  const amountOf=(source:Source,record:Row)=>{
    if (source.aggregate==='count') return 100;
    if (typeof source.field!=='string' || source.field==='') throw new Error('Period source needs a field or aggregate: count');
    return number(valueOf(source.entity,record,source.field));
  };
  for (const source of spec.sources) {
    if (!source.dateField) throw new Error('Period source needs a business date');
    for (const record of rowsOf(source)) {
      const date=valueOf(source.entity,record,source.dateField);
      // A row without the business date is in no period -- a Lead that was never contacted has
      // no `contactedAt`, a payment still open has no `paidOn`. That is an empty cell, not a
      // broken report: one such row used to 500 the whole month view (MPU OS, round-31). A
      // value that is present but not a date is still refused by name.
      if (date===undefined || date===null || date==='') continue;
      if (typeof date!=='string' || !/^\d{4}-\d{2}-\d{2}/u.test(date)) throw new Error('Report business date is unavailable');
      const row=rows.find(row=>row.period===date.slice(0,7));
      if (row) row.values[source.key]+=amountOf(source,record);
    }
  }
  const calculate=(values:Record<string,number>)=>{
    for (const column of spec.columns) {
      if (!column.formula) continue;
      const value=evaluateFormula(column.formula,values);
      // 与上面那条「没有业务日期的一行是空格,不是坏掉的报表」同一条规矩,也与 `derived`
      // 的 formula 同一条:除以零或缺操作数在那里是**空单元格**,不是 Infinity,也不是错误。
      // 这里以前是 `throw`,于是一列比率(违约率 = 逾期/组合、毛利率、达成率 —— 报表里最
      // 常见的一类计算列)只要遇到一个分母为零的月份,整张年表就答 500,而其他十一个月的
      // 数字都是好的。实测在一份微额信贷交付上:`incumprimento / carteira * 100`,一月份
      // 组合为零,`nocode judge` 与列表页全绿,报表页 `Invalid report formula` 500。
      // 出厂的 417 个行业包一个 `reports` 都没有,所以这条路上没有产品替后来的作者踩过它。
      if (value===null || !Number.isFinite(value)) { delete values[column.key]; continue; }
      values[column.key]=Math.round(value*100)/100;
    }
  };
  for (const row of rows) {
    for (const key of Object.keys(row.values)) row.values[key]/=100;
    calculate(row.values);
  }
  const totals=Object.fromEntries(spec.sources.map(source=>[source.key,Math.round(rows.reduce((sum,row)=>sum+row.values[source.key]*100,0))/100]));
  calculate(totals);
  const snapshots=(spec.snapshots??[]).map(source=>({key:source.key,label:source.label,value:rowsOf(source).reduce((sum,record)=>sum+amountOf(source,record),0)/100}));
  // A counted column is a number of things, not money: the renderer formats it as such.
  const columns=spec.columns.map(column=>({...column,kind:spec.sources.find(source=>source.key===column.key)?.aggregate==='count'?'count':'amount'}));
  return {id:spec.id,label:spec.label,currency:spec.currency,year,month:month??null,columns,rows,totals,snapshots,generatedAt:new Date().toISOString()};
}
