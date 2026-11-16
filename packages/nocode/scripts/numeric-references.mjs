/**
 * 按数字读的引用位,指到了一列数不出来的东西上。
 *
 * 一份 NightPOS 排班日历把 `schedule.amountField` 指到 `startAt`(`datetime`)。
 * `Number('2026-09-07T09:00:00Z')` 是 NaN,`formatFieldValue(NaN, {type:'datetime'})` 走到
 * date 分支「解析不出就原样印」,于是桌面视口 12 条记录印了 12 个字面的 `NaN`。
 * typecheck / build / 契约门 / smoke **全绿**,只有 `judge --url` 说了话:blocker,100 -> 75。
 * (commit ba0babfc;那一次修的是日历那一处,`record-fields.tsx` 的兜底是第二处。)
 *
 * 这道门是第三处,也是唯一在**声明**上就能说话的那一处:那两处修的都是「印出来别难看」,
 * 而一个指到 `startAt` 的 `amountField` 无论渲染器怎么退让,产品都少了一个作者以为自己
 * 声明过的合计。判据不问值,只问**声明的类型**:
 *
 *   引用位的目标列,它的 `type` 在不在
 *   `currency / money / price / amount / number / integer / decimal / rating / duration / percent`
 *   这一档里 —— 这正是 `record-fields.tsx` 会拿 `Intl.NumberFormat` 格式化的那一档
 *   (`MONEY_TYPES` + `NUMERIC_TYPES` + `percent`),也正是 `temporal-calendar-view.tsx` 修完
 *   之后用的那一份 `QUANTITY_TYPES`。三处同一份词表,不再各自演化。
 *
 * `autonumber` 不在里面,这是刻意的:它排版上是数字(右对齐、等宽数位),但它是一个单据号。
 * 把一列单据号加起来是 `measure-additivity.ts` 已经论证过的那种编造,而 `field-render.tsx`
 * 的 `QUANTITY_TYPES` 收它是因为那一份管的是**对齐**,不是能不能求和。
 *
 * ---------------------------------------------------------------------------------------
 * 引用位是 grep 契约类型与渲染器确认的,不是猜的。两个来源,因为两边各有一半:
 *
 *   `client/src/contract.ts`(`AppContract`,`business/types.ts` 是它的类型)
 *     views[].metrics[].field          aggregate 为 sum/average 时才是一列数
 *                                      (`dashboard-summary.tsx` 的 `MetricTile`:
 *                                       `records.reduce((s,r)=>s+toNumber(r[metric.field]))`)
 *     views[].charts[].yField          aggregate 不是 count 时(`chart-view.tsx` 的 `measure`)
 *     views[].schedule.amountField     `temporal-calendar-view.tsx`
 *     views[].schedule.transactions.amountField  同上,交易那一半
 *     views[].periodicGrid.valueFields 每一格是 `<input type="number">`(`periodic-grid.tsx`)
 *     queries[].measures[].field       aggregate 不是 count 时(服务端 `executeDeclaredQuery`)
 *
 *   `industry/domain-plan.json`(这两个键**不在** `contract.ts` 里 —— `projectContract` 的
 *   白名单没有它们,`FieldContract` 上没有 `rollup`,`AppContract` 上没有 `reports`)
 *     entities[].fields[].rollup.field  aggregate 为 sum/average 时(`rollup-fields.ts`)
 *     reports[].sources[].field         `period-report.ts` 的 `amountOf`,非 count 即求和
 *     reports[].snapshots[].field       同一个 `Source` 形状
 *
 * min/max 不收。一个 `min` 在日期列上是「最早的那一天」,是一句真话;而 sum/average 在日期列
 * 上没有任何一种读法成立。
 *
 * count 不收:它数的是行,不读任何一列(`period-report.ts` 的 `amountOf` 里 count 直接返回 1,
 * `MetricTile` 的 count 分支读 `records.length`)。
 *
 * ---------------------------------------------------------------------------------------
 * 语料标定 —— `new-sKills/precomputed/packs/*.json` 全部 **417** 个包:
 *
 *   检查到的引用位  **73**  (54 个 charts[].yField、12 个 metrics[].field、
 *                            7 个 rollup.field;出厂包一个 `schedule` / `queries` /
 *                            `reports` / `periodicGrid` 都没声明)
 *   命中            **0**
 *   目标列查不到    **0**
 *
 * 73 个全部指在 `number` / `currency` / `percent` 上(SensorReading.value、
 * CreditTransaction.amount、ExpenseLine.amount、QCResult.passRate…)。也就是说这道门在出厂
 * 语料上一次都不响,而它响的那一种形状,语料里根本没有产品替后来的作者踩过 —— 会写出
 * `amountField: startAt` 的是 derive / prd-payload 这条路上现写的载荷,不是包。
 * 判据本身不是空的:73 个引用位每一个都真的被解析、被查表、被比过类型。
 */

import { readFile } from 'node:fs/promises';
import path from 'node:path';
import { extractContract } from './render-app.mjs';

/**
 * 数得出来的那一档。
 *
 * 与 `record-fields.tsx` 的 `MONEY_TYPES` + `NUMERIC_TYPES` + `percent` 逐字相同,也与
 * `temporal-calendar-view.tsx` 的 `QUANTITY_TYPES` 逐字相同。改这里要三处一起改。
 */
export const QUANTITY_TYPES = [
  'currency', 'money', 'price', 'amount',
  'number', 'integer', 'decimal', 'rating', 'duration', 'percent',
];

const QUANTITY = new Set(QUANTITY_TYPES);
const lower = value => String(value ?? '').toLowerCase();
const isQuantity = type => QUANTITY.has(lower(type));
// 求和与求平均:这两个口径把一列的值真的加起来。`avg` 是服务端 `queries[].measures[]` 的拼法,
// `average` 是 metric 与 rollup 的拼法 —— 两种拼法同一件事,所以两个都认。
const SUMMED = new Set(['sum', 'average', 'avg']);

/**
 * 一个契约里所有「按数字读」的引用位,以及它们指到的列声明成了什么。
 *
 * 传进来的是一份**归一化**的模型而不是某一个文件:`contract.ts`、`domain-plan.json` 与
 * 语料里的行业包三种形状都能填成它,而判据只写一遍。`entities` 的每一项要有 `name` /
 * `label` / `fields[]`,字段要有 `name` / `label` / `type`(domain-plan 那一份传
 * `sourceType`)以及关系目标 `relation`(报表的字段路径要跟着它走)。
 */
export function numericReferences({ entities = [], views = [], queries = [], reports = [] } = {}) {
  const byEntity = new Map(
    entities.filter(entity => entity?.name).map(entity => [entity.name, entity]),
  );
  const fieldOf = (entityName, fieldName) =>
    (byEntity.get(entityName)?.fields ?? []).find(field => field?.name === fieldName) ?? null;

  const findings = [];
  let examined = 0;
  const say = (site, where, entityName, fieldPath, aggregate) => {
    if (typeof fieldPath !== 'string' || fieldPath === '') return;
    if (typeof entityName !== 'string' || entityName === '') return;
    // 报表的字段是一条可以跨关系的路径(`period-report.ts` 的 `valueOf` 最多走四段),
    // 而数出来的是**最后一段**那一列。其余引用位只有一段,走的是同一段代码。
    let owner = entityName;
    let field = null;
    const parts = fieldPath.split('.');
    for (const [index, part] of parts.entries()) {
      field = fieldOf(owner, part);
      if (!field) break;
      if (index === parts.length - 1) break;
      const relation = field.relation ?? field.relationEntity;
      const target = typeof relation === 'string'
        ? relation
        : relation && typeof relation === 'object' ? String(relation.entity ?? '') : '';
      if (!target) { field = null; break; }
      owner = target;
    }
    examined += 1;
    // 查不到那一列是另一件事(引用了不存在的列),这道门不报它:它答不上「声明的类型是什么」,
    // 而一道答不上来就开口的门,报出来的是自己的模型缺口而不是产品的缺陷。
    if (!field) return;
    if (isQuantity(field.type)) return;
    findings.push({
      site,
      where,
      entity: owner,
      entityLabel: byEntity.get(owner)?.label ?? owner,
      field: field.name,
      fieldLabel: field.label ?? field.name,
      type: lower(field.type) || '(未声明类型)',
      aggregate: aggregate ?? null,
      path: parts.length > 1 ? fieldPath : null,
    });
  };

  for (const view of views) {
    if (!view || typeof view !== 'object') continue;
    const own = Array.isArray(view.entities) ? view.entities[0] : undefined;
    for (const metric of view.metrics ?? []) {
      if (!SUMMED.has(lower(metric?.aggregate))) continue;
      say('metrics[].field', view.id, metric.entity ?? own, metric.field, lower(metric.aggregate));
    }
    for (const chart of view.charts ?? []) {
      if (lower(chart?.aggregate) === 'count') continue;
      say('charts[].yField', view.id, chart?.entity ?? own, chart?.yField, lower(chart?.aggregate) || null);
    }
    const schedule = view.schedule;
    if (schedule && typeof schedule === 'object') {
      say('schedule.amountField', view.id, own, schedule.amountField, null);
      const transactions = schedule.transactions;
      if (transactions && typeof transactions === 'object') {
        say('schedule.transactions.amountField', view.id, transactions.entity, transactions.amountField, null);
      }
    }
    // 每一格画的是 `<input type="number">`,行是 `view.entities[0]` 的记录(`PeriodicGrid`
    // 里 `const entity=view.entities[0]`,格子读的是那个实体的行)。
    for (const field of view.periodicGrid?.valueFields ?? []) {
      say('periodicGrid.valueFields', view.id, own, field, null);
    }
  }

  for (const query of queries) {
    for (const measure of query?.measures ?? []) {
      if (lower(measure?.aggregate) === 'count') continue;
      say('queries[].measures[].field', query.id, query.source, measure?.field, lower(measure?.aggregate) || null);
    }
  }

  for (const entity of entities) {
    for (const field of entity?.fields ?? []) {
      const rollup = field?.rollup;
      if (!rollup || typeof rollup !== 'object') continue;
      if (!SUMMED.has(lower(rollup.aggregate))) continue;
      say('rollup.field', `${entity.name}.${field.name}`, rollup.entity, rollup.field, lower(rollup.aggregate));
    }
  }

  for (const report of reports) {
    const sources = [...(report?.sources ?? []), ...(report?.snapshots ?? [])];
    for (const source of sources) {
      if (lower(source?.aggregate) === 'count') continue;
      say('reports[].sources[].field', report?.id, source?.entity, source?.field, lower(source?.aggregate) || 'sum');
    }
  }

  return { findings, examined };
}

/** `contract.ts` 那一半的模型。 */
export function modelFromContract(contract) {
  return {
    entities: (contract?.entities ?? []).map(entity => ({
      name: entity?.name,
      label: entity?.label ?? entity?.name,
      fields: (entity?.fields ?? []).map(field => ({
        name: field?.name,
        label: field?.label ?? field?.name,
        type: field?.type,
        relation: field?.relationEntity,
      })),
    })),
    views: contract?.views ?? [],
    queries: contract?.queries ?? [],
  };
}

/**
 * `domain-plan.json` 那一半 —— `rollup` 与 `reports`,`contract.ts` 里没有它们。
 *
 * 类型读 `sourceType`:`domain-plan.mjs` 的 `compileField` 把作者写下的 `type` 原样放在
 * 这个键上(只有 autonumber 这一个例外走了改写),而 `logicalType` 是存储形状 ——
 * 它把 currency 与 number 并成同一个词,拿它比就等于不比。
 */
export function modelFromDomainPlan(plan) {
  return {
    entities: (plan?.entities ?? []).map(entity => ({
      name: entity?.name,
      label: entity?.label ?? entity?.name,
      fields: (entity?.fields ?? []).map(field => ({
        name: field?.name,
        label: field?.label ?? field?.name,
        type: field?.sourceType ?? field?.logicalType,
        relation: field?.relation,
        rollup: field?.rollup,
      })),
    })),
    views: [],
    queries: [],
    reports: plan?.reports ?? [],
  };
}

const SITE_COPY = {
  'metrics[].field': '仪表盘指标',
  'charts[].yField': '图表的纵轴',
  'schedule.amountField': '日历格子里的「这一天的量」',
  'schedule.transactions.amountField': '日历的交易金额',
  'periodicGrid.valueFields': '周期表格里的数字输入格',
  'queries[].measures[].field': '声明查询的度量',
  'rollup.field': '父记录的合计',
  'reports[].sources[].field': '期间报表的一列',
};

const line = finding => `${SITE_COPY[finding.site] ?? finding.site}(${finding.site}`
  + `${finding.where ? ` @ ${finding.where}` : ''}${finding.aggregate ? ` · ${finding.aggregate}` : ''})`
  + `指到 ${finding.entity}.${finding.field}(${finding.type})`
  + `${finding.path ? `,路径 ${finding.path}` : ''}`
  + ` —— 「${finding.entityLabel} · ${finding.fieldLabel}」不是一个量`;

export const NUMERIC_REFERENCE_FIX = '把这个键改指到真正的量('
  + QUANTITY_TYPES.join(' / ')
  + '),或者删掉它 —— 一个数不出来的列不该占着「量」那一档:'
  + '渲染器要么原样印出 `NaN`,要么(修完之后)把这一格整个隐掉,两种结果里作者以为自己声明的'
  + '那个合计都不存在。';

export async function numericReferenceGate(appRoot) {
  let contract;
  try {
    contract = extractContract(await readFile(path.join(appRoot, 'client/src/contract.ts'), 'utf8'));
  } catch (error) {
    return {
      gate: 'numeric-references',
      status: 'fail',
      detail: '读不出 client/src/contract.ts,无法核对按数字读的引用位指在哪一列上',
      problems: [String(error?.message ?? error).slice(0, 300)],
    };
  }
  // `domain-plan.json` 是选读的:`rollup` 与 `reports` 只住在这里,而 `contract.ts` 那一半
  // 已经能自己回答。读不到就少查这两个键并在 detail 里说出来 —— 不假装查过。
  let plan = null;
  try {
    plan = JSON.parse(await readFile(path.join(appRoot, 'industry/domain-plan.json'), 'utf8'));
  } catch {
    // 见上:少一个来源,说清楚。
  }

  const fromContract = numericReferences(modelFromContract(contract));
  const fromPlan = plan ? numericReferences(modelFromDomainPlan(plan)) : { findings: [], examined: 0 };
  const findings = [...fromContract.findings, ...fromPlan.findings];
  const examined = fromContract.examined + fromPlan.examined;
  const planNote = plan ? '' : '(读不到 industry/domain-plan.json，`rollup` 与 `reports` 这两个键这次没查)';

  if (findings.length > 0) {
    return {
      gate: 'numeric-references',
      status: 'fail',
      detail: `${findings.length}/${examined} 个按数字读的引用位指到了数不出来的列上 —— `
        + '`Number(那一列的值)` 是 NaN,页面把它原样印成字面的 `NaN`,'
        + `而 typecheck、build 与契约门都看不见${planNote}`,
      problems: [...findings.map(line), NUMERIC_REFERENCE_FIX],
      fix: NUMERIC_REFERENCE_FIX,
    };
  }
  return {
    gate: 'numeric-references',
    status: 'pass',
    detail: examined === 0
      ? `这个产品没有声明任何按数字读的引用位${planNote}`
      : `${examined} 个按数字读的引用位都指在声明为量的列上${planNote}`,
  };
}
