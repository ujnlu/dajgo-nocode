// 请求点名了一种页面形态、载荷一个都没声明 —— derive 就该说,不该等 scaffold 之后的 surface-kind。
//
// 从「只认图表」推广到 `surfaceKindsNamed` 的整张词表:拦住下一趟运行的不是图表。实测一份
// PT COMEX 交付,请求写着「统一业务时间线」,载荷 32 个视图没有一个 Timeline,这里一声不响,
// 直到 verify 才说「点名 1 处、呈现 0 处」,答它付了一整趟 `redomain`。
import assert from 'node:assert/strict';
import test from 'node:test';
import { mkdir, writeFile, rm } from 'node:fs/promises';
import path from 'node:path';
import { scratchDir } from './paths.mjs';
import { derivePrecheck } from '../scripts/derive-precheck.mjs';

const payload = (views) => JSON.stringify({
  name: 'Loja', audience: 'tob', locale: 'pt-BR',
  entities: [{ name: 'Sale', label: 'Venda', primaryField: 'code', fields: [
    { name: 'code', label: 'Código', type: 'text' }, { name: 'total', label: 'Total', type: 'currency' }, { name: 'soldAt', label: 'Data', type: 'date' },
  ] }],
  roles: [{ id: 'admin', label: 'Admin', permissions: { Sale: ['*'] } }],
  views, navigation: views.map(view => ({ view: view.id })),
});

async function rootWith(request) {
  const root = await scratchDir('chart-precheck-');
  await mkdir(path.join(root, 'forge'), { recursive: true });
  await writeFile(path.join(root, 'forge/user-prompt.md'), request);
  return root;
}

test('a request naming 图表 with no ChartView is warned at derive', async () => {
  const root = await rootWith('# 销售\n- **报表**：查看总销售额及周/月/年图表，可自定义日期范围\n');
  try {
    const findings = await derivePrecheck(root, payload([{ id: 'vendas', type: 'EntityList', entity: 'Sale' }]));
    const hit = findings.find(f => f.code === 'NOCODE_SURFACE_KIND_UNDECLARED');
    assert.ok(hit, JSON.stringify(findings.map(f => f.code)));
    assert.equal(hit.severity, 'warn');
  } finally { await rm(root, { recursive: true, force: true }); }
});

test('declaring a ChartView, or charts on any view, silences it', async () => {
  const root = await rootWith('# 销售\n- 报表页面：周/月/年图表\n');
  try {
    const withChart = await derivePrecheck(root, payload([{ id: 'graficos', type: 'ChartView', entity: 'Sale' }]));
    assert.ok(!withChart.some(f => f.code === 'NOCODE_SURFACE_KIND_UNDECLARED'));
    const withCharts = await derivePrecheck(root, payload([{ id: 'painel', type: 'Dashboard', entity: 'Sale', charts: [{ id: 'c', label: 'c', entity: 'Sale', aggregate: 'count' }] }]));
    assert.ok(!withCharts.some(f => f.code === 'NOCODE_SURFACE_KIND_UNDECLARED'));
  } finally { await rm(root, { recursive: true, force: true }); }
});

test('a request that never mentions a chart is not asked for one', async () => {
  const root = await rootWith('# 销售\n- 销售列表页面：列出每笔销售\n');
  try {
    const findings = await derivePrecheck(root, payload([{ id: 'vendas', type: 'EntityList', entity: 'Sale' }]));
    assert.ok(!findings.some(f => f.code === 'NOCODE_SURFACE_KIND_UNDECLARED'));
  } finally { await rm(root, { recursive: true, force: true }); }
});

test('「chart of accounts」是科目表,不是图表 —— 会计请求不因它被警告', async () => {
  const root = await rootWith('# 会计\n- 科目表（chart_of_accounts）页面 /chart-of-account 显示账户列表\n- Chart of Accounts must list debit and credit columns\n');
  try {
    const findings = await derivePrecheck(root, payload([{ id: 'accounts', type: 'EntityList', entity: 'Sale' }]));
    assert.equal(findings.find(f => f.code === 'NOCODE_SURFACE_KIND_UNDECLARED'), undefined, JSON.stringify(findings.map(f => f.code)));
  } finally { await rm(root, { recursive: true, force: true }); }
});

test('the same request that also asks for a 柱状图 is still warned', async () => {
  const root = await rootWith('# 会计\n- 科目表 /chart-of-account\n- 报表页要有各科目余额的柱状图\n');
  try {
    const findings = await derivePrecheck(root, payload([{ id: 'accounts', type: 'EntityList', entity: 'Sale' }]));
    assert.ok(findings.find(f => f.code === 'NOCODE_SURFACE_KIND_UNDECLARED'));
  } finally { await rm(root, { recursive: true, force: true }); }
});

// 推广之后才认得的那一族。词表与「科目表」剔除都在 `surfaceKindsNamed` 里 —— 门读的同一份。
test('请求点名时间线、载荷没有 Timeline —— 这里就说,不等 verify', async () => {
  const root = await rootWith('# 客户\n- 客户详情、业务单和订单共用一条按时间排序的沟通时间线\n');
  try {
    const findings = await derivePrecheck(root, payload([{ id: 'vendas', type: 'EntityList', entity: 'Sale' }]));
    const hit = findings.find(f => f.code === 'NOCODE_SURFACE_KIND_UNDECLARED');
    assert.ok(hit, JSON.stringify(findings.map(f => f.code)));
    assert.deepEqual(hit.kinds, ['Timeline']);
  } finally { await rm(root, { recursive: true, force: true }); }
});

test('声明了 TimelineView 就算答过,哪怕它之后会不会降级是 verify 的问题', async () => {
  const root = await rootWith('# 客户\n- 一条按时间排序的沟通时间线\n');
  try {
    // `canonicalKindFor` 会去问 `supportsKind`(读 `entities` 与 `stateMachines`),而一份 payload
    // 的状态机写在字段的 `transitions` 里 —— 走那条路,这个明明声明了 Timeline 的载荷会被读成
    // 「没有 Timeline」,于是对着已经答过的作者再喊一遍。这里读的是作者写下的 `type`。
    const findings = await derivePrecheck(root, payload([{ id: 'linha', type: 'TimelineView', entity: 'Sale' }]));
    assert.equal(findings.find(f => f.code === 'NOCODE_SURFACE_KIND_UNDECLARED'), undefined,
      JSON.stringify(findings.map(f => f.code)));
  } finally { await rm(root, { recursive: true, force: true }); }
});

test('一句话点名两种形态时两种都点名', async () => {
  const root = await rootWith('# 运营\n- 订单看板与总销售额趋势图各一页\n');
  try {
    const findings = await derivePrecheck(root, payload([{ id: 'vendas', type: 'EntityList', entity: 'Sale' }]));
    const hit = findings.find(f => f.code === 'NOCODE_SURFACE_KIND_UNDECLARED');
    assert.deepEqual(hit?.kinds, ['Board', 'Chart']);
    // 已经声明到的那一半不再被要求。
    const half = await derivePrecheck(root, payload([{ id: 'quadro', type: 'KanbanBoard', entity: 'Sale' }]));
    assert.deepEqual(half.find(f => f.code === 'NOCODE_SURFACE_KIND_UNDECLARED')?.kinds, ['Chart']);
  } finally { await rm(root, { recursive: true, force: true }); }
});

// 地址不是形态。这条剔除本来只在门那边,现在两边共用。
test('`/dashboard` 是个地址,不是点名了一张仪表盘', async () => {
  const root = await rootWith('# 销售\n| 角色 | 预期落点 |\n|---|---|\n| 管理员 | `/dashboard` |\n');
  try {
    const findings = await derivePrecheck(root, payload([{ id: 'vendas', type: 'EntityList', entity: 'Sale' }]));
    assert.equal(findings.find(f => f.code === 'NOCODE_SURFACE_KIND_UNDECLARED'), undefined,
      JSON.stringify(findings.map(f => f.code)));
  } finally { await rm(root, { recursive: true, force: true }); }
});
