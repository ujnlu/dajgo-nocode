// 一张仪表盘只剩一个标题，是这套渲染器唯一还能生成的空白页 —— 而它是被文档送进去的。
//
// `payload-help.mjs` 把这个键记作 `dashboardTables: [<entity>]`：「名点这张仪表盘在自己的数字
// 下面列哪几个**实体**」。`TableDashboard` 却把每个名字当 **View id** 去 `CONTRACT.views` 里
// 找。照着文档写的作者一个都对不上，而对不上的后果不是少一张表：那一行剩下的只有
// `<h1>{view.title}</h1>`，整页就是一个标题。
//
// 两份判过的交付栽在同一个形状上。行政运营控制台记的是「三个关键 dashboard 型页面仅显示标题，
// 阻断首页概览、费用导入与预算差异主流程」——按 blocker 算，整份交付的 D0 拿到 0.5 乘数，另有
// 首页汇总、费用导入、预算差异、信息架构一串条目一起判 0；另一份记的是「管理驾驶舱未实现；
// 老板审批工作台、系统管理和多个领域总览只显示页面标题」。
//
// 通向这同一个空白页的路不止一条：空数组也是真值，所以 `dashboardTables: []` 一样只画标题；
// 声明的 id 存在但不是 List 时一张也不剩；逐角色的可达性过滤同样能清空它，于是同一页对老板
// 是空白、对报价员不是。所以这份测试守的不是「认得出实体名」这一件事，而是**这一支永远不许
// 成为一页空白的原因**。
import assert from 'node:assert/strict';
import { readFile } from 'node:fs/promises';
import path from 'node:path';
import test from 'node:test';
import { fileURLToPath } from 'node:url';

const ROOT = path.dirname(path.dirname(fileURLToPath(import.meta.url)));
const source = () => readFile(
  path.join(ROOT, 'template-fragment/structures/dashboard-view.tsx'), 'utf8',
);

// 函数体：从签名切到下一个顶层 `\n}` 为止。断言必须落在这一支里，否则整份文件里到处都能
// 匹配到 `DashboardContent`，而这一支照样只画标题。
function bodyOf(text, signature) {
  const start = text.indexOf(signature);
  assert.notEqual(start, -1, `找不到 ${signature}`);
  const end = text.indexOf('\n}', start);
  assert.notEqual(end, -1, `${signature} 没有闭合`);
  return text.slice(start, end);
}

test('两种词汇都认：View id 与实体名各有一条查法', async () => {
  const resolve = bodyOf(await source(), 'function declaredDashboardTables(');
  assert.match(resolve, /candidate\.id === name/, '没有按 View id 找');
  assert.match(resolve, /candidate\.entities/, '没有按实体名找 —— 文档记的正是实体名');
  // 只找 List：一张详情页嵌进仪表盘不是「列一张表」。
  assert.match(resolve, /CANONICAL_KIND\[candidate\.id\] === 'List'/);
});

test('空数组进不了这一支：分支判的是解出来几张，不是声明了没有', async () => {
  const branch = bodyOf(await source(), 'export function DashboardView(');
  // `view.dashboardTables ? …` 是原来的写法，而 `[]` 是真值。
  assert.doesNotMatch(
    branch, /view\.dashboardTables\s*\?/,
    '又在用 `view.dashboardTables` 的真假分支 —— `dashboardTables: []` 会走回只有标题的那一页',
  );
  assert.match(branch, /declaredDashboardTables\(view\)\.length > 0/);
  assert.match(branch, /DashboardContent/, '解不出来时没有退回仪表盘自己的内容');
});

test('这个角色一张表都进不去时退回仪表盘自己的内容，不留一个孤零零的标题', async () => {
  const table = bodyOf(await source(), 'function TableDashboard(');
  assert.match(table, /viewReachableBy/, '没有按角色过滤 —— 一张进不去的表会画成空');
  assert.match(
    table, /tables\.length===0[\s\S]{0,200}DashboardContent/,
    '过滤到零张时没有退回 DashboardContent',
  );
});

test('表在数字下面：这一支也画自己的读数', async () => {
  const table = bodyOf(await source(), 'function TableDashboard(');
  // 文档说的是「在自己的数字**下面**」列表，而这一支从前一个数字都不画。
  assert.match(table, /MetricTiles|SummaryTiles/, '一个读数都不画');
  const tiles = Math.min(
    ...['MetricTiles', 'SummaryTiles'].map(name => table.indexOf(name)).filter(at => at >= 0),
  );
  assert.ok(tiles < table.indexOf('tables.map'), '读数画在表后面了');
});
