// Reading a prose request's own page list, run rather than read.
//
// The measurement these protect, from the eight delivered runs of one evaluation set
// (医疗实验室 / 经销商销售 / 事件上报 / 健身教练 / 个人预算 / 家庭开支 / 数字纪念馆 /
// 车辆安保): `prd-payload --draft` shipped **0 views and 0 navigation entries** on all
// eight, while the payloads those runs delivered carried **126 of each** — 18.6% of the
// 170,596 payload bytes they authored by hand, and the whole of the page-shape decision.
// Six of the eight requests state their pages in an information-architecture section and
// seven in a module section.
//
// The fixtures below are cuts of those requests' *shapes* rather than the requests: the
// five declaration forms and the false positives each one produced. `temp/` is not part of
// this package, and a test that needs a file outside it to say anything stops running the
// moment that file moves.
import assert from 'node:assert/strict';
import test from 'node:test';
import { isPageLabel, isQualifiedPage, prdProsePages } from '../scripts/prd-pages.mjs';

// Shape 1 (a bold label with a colon) and shape 5 (a label carrying its own route).
const BUDGET = `# 某预算应用

## 5. 功能模块
- 计划账单管理：支持添加、编辑、删除计划账单。
- 日历月视图：以周日到周六的网格显示当前月份。
- 响应式布局：在平板宽度及以下，导航栏可折叠或堆叠，表格可水平滚动，表单垂直堆叠。
- UI一致性：所有页面按钮样式统一（编辑=蓝色，保存=绿色，删除=红色，取消=灰色）。

## 7. 页面与信息架构
- 主页（/）：显示仪表盘摘要。
- 分类页面（/categories/）：管理分类。
- 日历页面（/calendar/）：显示月度日历和日详情。
- 设置页面（/settings/）：包含SMTP配置、警报配置、应用设置和提醒历史。
`;

// Shape 2 (an indented list under a surface heading) from a different industry.
const INCIDENT = `# 某事件管理系统

## 7. 页面与信息架构

- **移动端**：
  - 主页/仪表板：事件计数卡片
  - 我的事件：事件列表（按状态过滤）
  - 通知：通知列表
- **Web 管理后台**：
  - 登录页
  - 事件管理：表格（过滤、分页）、详情页
  - 用户管理：用户列表、添加/编辑用户模态框
`;

// Shape 3 (one sentence enumerating every page) and shape 4 (a `###` per module), plus the
// false positive shape 3 produced: an ordinary descriptive bullet that happens to name a
// page and list six things that are not pages.
const HOUSEHOLD = `# 某家庭开支应用

## 5. 功能模块

### 仪表板
- 显示本月支出总额。

### 类别管理
- 增删改类别。

### 客户见证
- 在落地页展示客户见证，包含前后对比照片、星级评分、引用语、客户姓名和角色、结果摘要徽章。

## 7. 页面与信息架构

应用包含以下UI页面：Landing Page、Login、Dashboard、Expenses、Budgets、Settings。
`;

// The other end of shape 3: the count closes the list rather than the lead-in opening it.
const GATEHOUSE = `# 某车辆安保系统

## 5. 功能模块

提供仪表盘、车牌查询、住户车辆、施工车辆、员工车辆和搜索历史六个工作页面。
`;

const labelsOf = text => prdProsePages(text).map(page => page.label);

test('a page list is read out of both the module section and the IA section', () => {
  const pages = prdProsePages(BUDGET);
  const labels = pages.map(page => page.label);
  assert.ok(labels.includes('计划账单管理'), labels.join(' '));
  assert.ok(labels.includes('分类页面'), labels.join(' '));
  // Deduplicated by label across the two sections, in document order: the IA section is
  // read second and a page both sections name is one page.
  assert.equal(new Set(labels).size, labels.length);
});

test('a page states its own route, and the route is the one the request wrote', () => {
  const byLabel = new Map(prdProsePages(BUDGET).map(page => [page.label, page]));
  assert.equal(byLabel.get('分类页面').route, '/categories');
  assert.equal(byLabel.get('主页').route, '/');
  // The parenthetical carrying the route is not part of the title.
  assert.equal(byLabel.get('设置页面').label, '设置页面');
});

test('the shape a page names out loud is read with `surface-kind`\'s own vocabulary', () => {
  const byLabel = new Map(prdProsePages(BUDGET).map(page => [page.label, page]));
  assert.equal(byLabel.get('日历页面').kind, 'Calendar');
  // 「主页（/）：显示仪表盘摘要」 names the shape in its description rather than its title,
  // and `surface-kind` holds the delivered product to it either way.
  assert.equal(byLabel.get('主页').kind, 'Dashboard');
  // A page that names no shape says so rather than guessing one.
  assert.equal(byLabel.get('分类页面').kind, null);
});

test('an indented list under a bullet that states nothing is a grouping', () => {
  const byLabel = new Map(prdProsePages(INCIDENT).map(page => [page.label, page]));
  assert.equal(byLabel.get('我的事件').group, '移动端');
  assert.equal(byLabel.get('事件管理').group, 'Web 管理后台');
  // The heading is not itself a page.
  assert.ok(!byLabel.has('移动端'));
  // A bullet with content of its own is a page even when nothing indents under it.
  assert.equal(byLabel.get('登录页').group, 'Web 管理后台');
});

test('a `###` per module is a page, and its heading closes the grouping above it', () => {
  const labels = labelsOf(HOUSEHOLD);
  assert.ok(labels.includes('仪表板'), labels.join(' '));
  assert.ok(labels.includes('类别管理'), labels.join(' '));
});

test('one sentence enumerating pages is read, from either end', () => {
  const labels = labelsOf(HOUSEHOLD);
  for (const page of ['Landing Page', 'Login', 'Dashboard', 'Expenses', 'Budgets', 'Settings']) {
    assert.ok(labels.includes(page), `${page} missing from ${labels.join(' ')}`);
  }
  const gatehouse = labelsOf(GATEHOUSE);
  // The enumeration verb attaches to the first item and the counting phrase to the last;
  // both are trimmed off the item they landed on.
  assert.ok(gatehouse.includes('仪表盘'), gatehouse.join(' '));
  assert.ok(gatehouse.includes('搜索历史'), gatehouse.join(' '));
  assert.ok(!gatehouse.some(label => label.includes('提供')), gatehouse.join(' '));
  assert.ok(!gatehouse.some(label => label.includes('六个')), gatehouse.join(' '));
});

test('a descriptive bullet that mentions a page is not an enumeration of pages', () => {
  // 「在落地页展示客户见证，包含前后对比照片、星级评分、引用语、客户姓名和角色、结果摘要
  // 徽章」 names a page and lists six things, none of which is one. Reading a page noun
  // anywhere in the line as the announcement turned one request's twelve modules into 39
  // fragments — 创建, 编辑, 删除, 角色, 星级评分.
  const labels = labelsOf(HOUSEHOLD);
  for (const fragment of ['星级评分', '引用语', '客户姓名', '结果摘要徽章', '前后对比照片']) {
    assert.ok(!labels.includes(fragment), `${fragment} was read as a page`);
  }
});

test('a page title is one clause, capped where the corpus caps its own view titles', () => {
  // 4,951 authored view titles across the 416 shipped packs: CJK runs to 21 characters,
  // latin to 35. Past that the line is a sentence, and a sentence that happens to contain
  // an entity label would bind and ship as a page.
  assert.ok(isPageLabel('分类页面'));
  assert.ok(isPageLabel('积分余额、消耗压力与生成队列'));
  assert.ok(!isPageLabel('删除练习时，若被训练计划引用，显示警告并要求双重确认'));
  assert.ok(!isPageLabel('增加日历页面每个日期格子的垂直高度使其能容纳最多六个账单'));
  assert.ok(isPageLabel('Resource Image Management'));
  // A clause that survives the ceiling is stopped by its own punctuation.
  assert.ok(!isPageLabel('无需水平滚动；表单垂直堆叠'));
  const labels = labelsOf(BUDGET);
  assert.ok(!labels.some(label => label.includes('导航栏可折叠')), labels.join(' '));
});

test('a title that narrows its subject is marked rather than dropped', () => {
  // This renderer has no single-record kind (`RAW_TYPE` carries no `Detail` or `Form`), and
  // 「我的事件」 is the same table with a filter — so neither should claim an entity's one
  // drawn surface while an unqualified page for it is standing behind it.
  assert.ok(isQualifiedPage('客户详情页'));
  assert.ok(isQualifiedPage('事件创建表单'));
  assert.ok(isQualifiedPage('我的事件'));
  assert.ok(!isQualifiedPage('事件管理'));
  assert.ok(!isQualifiedPage('分类页面'));
  const byLabel = new Map(prdProsePages(INCIDENT).map(page => [page.label, page]));
  assert.equal(byLabel.get('我的事件').qualified, true);
  assert.equal(byLabel.get('事件管理').qualified, false);
});

test('a request with no page sections reads as no pages rather than as prose', () => {
  // 2 of the 8 measured requests delegate §7 outright: 「本维度未由用户明确约束，由 Builder
  // 自主设计」. That section states nothing, and reading a page out of it would be inventing
  // one — `derive`'s per-entity synthesis is the right answer there and still runs.
  const delegated = `# 某系统

## 7. 页面与信息架构
本维度未由用户明确约束，由 Builder 在不改变已确认目标的前提下自主设计；不作为需求验收项。
`;
  assert.deepEqual(prdProsePages(delegated), []);
  assert.deepEqual(prdProsePages(''), []);
});
