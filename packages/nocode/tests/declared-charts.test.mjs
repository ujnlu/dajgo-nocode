// `charts` 一直被投影进契约，一直没有读者：一个 View 可以声明「按月份看总花费」，页面画的
// 却是 ChartView 自己猜出来的维度和度量。这条测试钉两件事——声明的轴要被用上，以及一个
// 不是图表的 View 上声明 charts 必须有人说出来，而不是安静地什么都不画。
import assert from 'node:assert/strict';
import { readFile } from 'node:fs/promises';
import path from 'node:path';
import test from 'node:test';
import { fileURLToPath } from 'node:url';

import { aggregateChartSeries } from '../template-fragment/structures/chart-series.ts';
import { derivePrecheck } from '../scripts/derive-precheck.mjs';
import { scratchDir } from './paths.mjs';

const ROOT = path.dirname(path.dirname(fileURLToPath(import.meta.url)));
const structure = name => readFile(
  path.join(ROOT, 'template-fragment/structures', name), 'utf8',
);

test('ChartView 优先用声明的 xField / yField / aggregate', async () => {
  const source = await structure('chart-view.tsx');
  assert.match(source, /function declaredAxes\(/u);
  // 每一条声明都画一块面板，不是只画第一条。
  assert.match(source, /view\.charts && view\.charts\.length > 0 \? view\.charts : \[undefined\]/u);
  assert.match(source, /drawable\.map\(\(chart, index\) =>/u);
  // 声明的列在实体上不存在时回落到猜，而不是画一根空轴——和这个渲染器对「解析不到的
  // 声明」一贯的处理一致。
  // 声明的仍然优先；猜的那一半多了一道「加得起来吗」。真跑产物抓到的：招聘漏斗挑了
  // `applicationNo`（autonumber）当度量，六根柱子全是 0，标题写着「投递编号 按 招聘阶段」。
  assert.match(source, /declaredMeasure\s*\?\? fields\.find\(field => isNumericField\(field\.type\) && isAdditiveMeasure\(field\.type\)\)/u);
  // count 是「没有度量」的声明；average 要真的除以落进桶里的行数，而不是页面总行数。
  assert.match(source, /axes\?\.aggregate === 'count'\s*\n?\s*\? null/u);
  assert.match(source, /import\s*\{[^}]*\baggregateChartSeries\b[^}]*\}\s*from\s*['"]\.\/chart-series['"]/u);
  const call = /aggregateChartSeries\(normalized,\s*\{([^}]+)\}\)/u.exec(source);
  assert.ok(call, 'ChartView 必须调用抽取后的真实聚合器');
  for (const binding of [
    /dimension:\s*dimension\.field\.name/u,
    /measure:\s*measure\?\.name/u,
    /aggregate:\s*axes\?\.aggregate/u,
    /date:\s*isDateField\(dimension\.field\.type\)/u,
    /states:\s*dimension\.states/u,
  ]) assert.match(call[1], binding);
});

test('真实聚合器按桶内有效行求平均，空状态为零；求和和计数保持各自语义', () => {
  const records = [
    { month: 'Jan', totalCost: 10 }, { month: 'Jan', totalCost: 30 },
    { month: 'Jan', totalCost: 'invalid' }, { month: 'Feb', totalCost: 90 },
    { month: '', totalCost: 999 }, { totalCost: 999 },
  ];
  const spec = { dimension: 'month', measure: 'totalCost', states: ['Jan', 'Feb', 'Mar'] };
  assert.deepEqual(aggregateChartSeries(records, { ...spec, aggregate: 'average' }), [
    { key: 'Jan', value: 20 }, { key: 'Feb', value: 90 }, { key: 'Mar', value: 0 },
  ]);
  assert.deepEqual(aggregateChartSeries(records, { ...spec, aggregate: 'sum' }), [
    { key: 'Jan', value: 40 }, { key: 'Feb', value: 90 }, { key: 'Mar', value: 0 },
  ]);
  // ChartView 的 count 分支不交 measure，所以无效金额的行仍计为一条记录。
  assert.deepEqual(aggregateChartSeries(records, { ...spec, measure: undefined, aggregate: 'count' }), [
    { key: 'Jan', value: 3 }, { key: 'Feb', value: 1 }, { key: 'Mar', value: 0 },
  ]);
});

test('平均值要在副标题里说出来：同一张图求和还是求平均，看不出来', async () => {
  const source = await structure('chart-view.tsx');
  assert.match(source, /COPY\.average/u);
});

async function precheck(payload) {
  const root = await scratchDir('nocode-charts-');
  return derivePrecheck(root, JSON.stringify(payload));
}

const CHART = { xField: 'month', yField: 'totalCost', aggregate: 'sum' };

test('不是图表的 View 上声明 charts，要报出来', async () => {
  const findings = await precheck({
    name: '成本台账',
    entities: [{ name: 'Cost', label: '费用', fields: [{ name: 'month', label: '月份', type: 'text' }] }],
    views: [{ id: 'costs', type: 'EntityList', title: '费用', entity: 'Cost', charts: [CHART, CHART] }],
  });
  const charts = findings.find(finding => finding.code === 'NOCODE_CHARTS_NOT_DRAWN');
  assert.ok(charts, '一个到不了页面的声明必须有人说出来');
  assert.equal(charts.severity, 'warn');
  assert.deepEqual(charts.views, [{ view: 'costs', type: 'EntityList', ignored: 2 }]);
  assert.match(charts.fix, /Chart/u);
});

test('Dashboard 上的 charts 会画（DeclaredDashboardCharts），不再被报成没人读', async () => {
  const findings = await precheck({
    name: '成本台账',
    entities: [{ name: 'Cost', label: '费用', fields: [{ name: 'month', label: '月份', type: 'text' }] }],
    views: [{ id: 'workspace', type: 'Dashboard', title: '首页', entity: 'Cost', charts: [CHART, CHART] }],
  });
  assert.equal(findings.find(finding => finding.code === 'NOCODE_CHARTS_NOT_DRAWN'), undefined);
});

test('Chart 视图声明几张都闭嘴——每一条都会画成一块面板', async () => {
  const one = await precheck({
    name: '成本台账',
    entities: [{ name: 'Cost', label: '费用', fields: [{ name: 'month', label: '月份', type: 'text' }] }],
    views: [{ id: 'spend-trend', type: 'Chart', title: '花费趋势', entity: 'Cost', charts: [CHART] }],
  });
  assert.equal(one.find(finding => finding.code === 'NOCODE_CHARTS_NOT_DRAWN'), undefined);

  const many = await precheck({
    name: '成本台账',
    entities: [{ name: 'Cost', label: '费用', fields: [{ name: 'month', label: '月份', type: 'text' }] }],
    views: [{ id: 'spend-trend', type: 'Chart', title: '花费趋势', entity: 'Cost', charts: [CHART, CHART, CHART] }],
  });
  assert.equal(many.find(finding => finding.code === 'NOCODE_CHARTS_NOT_DRAWN'), undefined,
    '三条声明在一个 Chart 视图上是三块面板，不是两条被丢掉');
});
