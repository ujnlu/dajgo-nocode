// 首页有了时间模型之前，每个面板都是把它能读到的记录**全部**加起来。
//
// 一份酒店运营 PRD 要求首页做到「返回本月」「1–12 月切换」「周一至周日」「所有 KPI、异常和
// 订单数据共享同一月份范围」；交付出来的页面一个都没有，验收评审给首页打 13/40，P0 就是这条。
// 数字本身没有说谎——它从没声称自己是「本月营收」——但它没有口径，而在一个用来经营生意的页面
// 上，没有口径比错更麻烦：它没法和上个月比、没法和目标比、也没法和它自己昨天比。
//
// 这个文件分两半，和被测的两个模块一一对应：
//   month-window.ts   纯算术，`node --test` 直接导入，跑真的、断言真的行为。
//   month-scope.tsx   接线（React + 契约），只能对源码断言。
import assert from 'node:assert/strict';
import { readFile } from 'node:fs/promises';
import path from 'node:path';
import test from 'node:test';
import { fileURLToPath } from 'node:url';
import { templateFile } from './paths.mjs';
import {
  dateOf, isCurrentMonth, monthKeyOf, openingMonth, recordsInMonth, shiftMonth, startOfMonth,
} from '../template-fragment/structures/month-window.ts';

const ROOT = path.dirname(path.dirname(fileURLToPath(import.meta.url)));
const structure = name => readFile(
  path.join(ROOT, 'template-fragment/structures', name), 'utf8',
);

const D = (iso) => new Date(iso);

test('打开的月份：本月有东西就是本月', () => {
  const now = D('2026-08-15T00:00:00');
  const month = openingMonth([D('2026-08-03T00:00:00'), D('2026-01-09T00:00:00')], now);
  assert.equal(monthKeyOf(month), monthKeyOf(now));
  // 返回的是当月 1 号，不是 now 本身——网格和筛选都按月首对齐。
  assert.equal(month.getDate(), 1);
});

test('本月空的时候落到最忙的那个月，而不是第一条记录所在的月', () => {
  const now = D('2026-08-15T00:00:00');
  // 顺序刻意让「第一条」和「最忙」不是同一个月：原来的默认值是「第一条记录的月份」，
  // 也就是 API 恰好用什么顺序返回——一张排了一年的日历会打开在任意一个月上。
  const dates = [D('2026-03-02T00:00:00'), D('2026-06-01T00:00:00'), D('2026-06-20T00:00:00')];
  assert.equal(monthKeyOf(openingMonth(dates, now)), monthKeyOf(D('2026-06-01T00:00:00')));
});

test('打平时取更近的那个月——否则「决定性」就退化成 Map 的插入顺序', () => {
  const now = D('2026-08-15T00:00:00');
  // 5 月和 3 月各两条。按「先看到的赢」会随喂入顺序变；这里钉的是两件事：不随顺序变，
  // 且取更近的那个月。
  const dates = [
    D('2026-03-07T00:00:00'), D('2026-03-22T00:00:00'),
    D('2026-05-04T00:00:00'), D('2026-05-19T00:00:00'),
  ];
  assert.equal(monthKeyOf(openingMonth(dates, now)), monthKeyOf(D('2026-05-01T00:00:00')));
  // 反过来喂同一组日期，答案必须一样。这才是「不依赖迭代顺序」的实测。
  assert.equal(monthKeyOf(openingMonth([...dates].reverse(), now)), monthKeyOf(D('2026-05-01T00:00:00')));
});

test('每月各一条时，首页开在最近有数据的那个月，而不是最老的', () => {
  // 播出来的产品就是这个形状：每个月一两条，计数全平，平局方向直接决定首页画什么。
  // 实测过的那一页开在了最老的月份，四张瓦片全是 0。
  const now = D('2026-08-15T00:00:00');
  const dates = [
    D('2026-02-11T00:00:00'), D('2026-04-03T00:00:00'), D('2026-06-27T00:00:00'),
  ];
  assert.equal(monthKeyOf(openingMonth(dates, now)), monthKeyOf(D('2026-06-01T00:00:00')));
});

test('一条日期都没有就是本月，不是 1970 年 1 月', () => {
  const now = D('2026-08-15T00:00:00');
  assert.equal(monthKeyOf(openingMonth([], now)), monthKeyOf(now));
  assert.equal(monthKeyOf(openingMonth([null, null], now)), monthKeyOf(now));
});

test('空值不是纪元：`new Date(null)` 是 1970，`dateOf(null)` 不是', () => {
  // 这一条是真陷阱。`new Date('')` 是 Invalid，但 `new Date(null)` 正好是纪元——一个日期
  // 字段每行都为空的实体，会把 1970 年 1 月报成自己最忙的月份，页面就开在那儿。
  assert.equal(dateOf(null), null);
  assert.equal(dateOf(undefined), null);
  assert.equal(dateOf(''), null);
  assert.equal(dateOf('不是日期'), null);
  assert.equal(dateOf('2026-08-03')?.getFullYear(), 2026);
  const now = D('2026-08-15T00:00:00');
  assert.equal(monthKeyOf(openingMonth([dateOf(null), dateOf('')], now)), monthKeyOf(now));
});

test('筛月份按月边界，不按 30 天窗口；无日期的行落在所有月份之外', () => {
  const rows = [
    { id: 'a', at: '2026-08-01T00:00:00' },
    { id: 'b', at: '2026-08-31T23:59:00' },
    { id: 'c', at: '2026-07-31T23:59:00' },
    { id: 'd', at: '2026-09-01T00:00:00' },
    { id: 'e', at: '' },
    { id: 'f', at: null },
  ];
  const inAugust = recordsInMonth(rows, 'at', D('2026-08-10T00:00:00'));
  assert.deepEqual(inAugust.map(r => r.id), ['a', 'b']);
  // 没有日期的行不能「哪个月都算」——那会让同一行在十二个月里各出现一次。
  for (const month of ['2026-07-10', '2026-09-10', '2026-01-10']) {
    assert.equal(recordsInMonth(rows, 'at', D(`${month}T00:00:00`)).some(r => r.id === 'e' || r.id === 'f'), false);
  }
});

test('前后翻月跨年，且始终落在月首', () => {
  const dec = D('2026-12-05T00:00:00');
  assert.equal(shiftMonth(dec, 1).getFullYear(), 2027);
  assert.equal(shiftMonth(dec, 1).getMonth(), 0);
  assert.equal(shiftMonth(dec, 1).getDate(), 1);
  const jan = D('2026-01-20T00:00:00');
  assert.equal(shiftMonth(jan, -1).getFullYear(), 2025);
  assert.equal(shiftMonth(jan, -1).getMonth(), 11);
  // 31 号往前翻不能落进「2 月 31 日」再被 JS 顺延到 3 月——归一到月首就没有这个问题。
  assert.equal(shiftMonth(D('2026-03-31T00:00:00'), -1).getMonth(), 1);
  assert.equal(startOfMonth(D('2026-03-31T00:00:00')).getDate(), 1);
});

test('「是不是本月」比的是年+月，不是月数', () => {
  const now = D('2026-08-15T00:00:00');
  assert.equal(isCurrentMonth(D('2026-08-01T00:00:00'), now), true);
  // 同一个月份数、不同年——只比 getMonth() 的实现会把它判成本月。
  assert.equal(isCurrentMonth(D('2025-08-01T00:00:00'), now), false);
  assert.equal(isCurrentMonth(D('2026-07-01T00:00:00'), now), false);
});

test('没有日期字段的实体不被筛，而且明说自己是「全部」', async () => {
  const source = await structure('month-scope.tsx');
  // 这是本次唯一的拒绝：目录型实体（菜品、套餐）没有月份。按「最后编辑时间」去筛，会在
  // 没人改过菜单的月份里把菜单清空。`bucketsFor` 对趋势图早就是这条同样的硬闸门。
  assert.match(source, /if \(!field\) return \{ records, scoped: false \};/u);
  assert.match(source, /if \(!scope\) return \{ records, scoped: false \};/u);
  // 而「不被筛」必须被说出来，否则一页里有的面板是一个月、有的是全部，读者无从分辨。
  assert.match(source, /export function windowSuffix\(scoped: boolean, scope: MonthScope \| null\): string \{\s*return scope && !scoped \? ` · \$\{COPY\.allTime\}` : '';/u);
  // 页面本身没有月份时不标「全部」——那是在强调一个这一页并不做的区分。
  assert.match(source, /scope && !scoped/u);
});

test('趋势用的日期字段和范围用的是同一个，否则两块面板各算各的月', async () => {
  const scope = await structure('month-scope.tsx');
  const summary = await structure('dashboard-summary.tsx');
  // 钉的是「只有一处定义」，不是任一处的源码长相。原先两边各钉一行相同的
  // `fields.find(isDateField)`，`scopingFieldOf` 一学会「配置型实体没有时间轴」，
  // 这条断言就只会说文本不匹配，而真正的缺陷是 TrendCard 手里那份私有副本仍按
  // 锁定日期画图、瓦片却已经不数它了。
  assert.match(scope, /export function scopingFieldOf\([\s\S]*?\): DeclaredField \| undefined \{/u);
  assert.match(scope, /isDateField\(field\.type\)/u,
    '范围仍然按声明的日期字段选列');
  // TrendCard 必须调用共用的那一处，而不是自己再找一遍。共用点现在是 timelineFieldOf：
  // 它先问 scopingFieldOf 要声明的日期列，问不到才按值认月份列（见下一条测试）。
  assert.match(scope, /export function timelineFieldOf\(/u);
  assert.match(summary, /const dateField = timelineFieldOf\(entity, records\);/u);
  assert.match(scope, /const field = timelineFieldOf\(entity, records\);/u,
    'scopeToMonth 与 TrendCard 必须解析同一根时间轴');
  assert.doesNotMatch(summary, /const dateField = fields\.find\(field => isDateField\(field\.type\)\);/u,
    'TrendCard 不能保留私有的日期字段查找：两处分叉时趋势和瓦片会各算各的月');
  // 配置型实体没有时间轴——这条短路必须在共用的那一处，才能同时管住两块面板。
  assert.match(scope, /kind === 'settings-aggregate'/u);
});

test('月份范围只使用当前角色可读的日期字段', async () => {
  const scope = await structure('month-scope.tsx');
  const grid = await structure('month-grid.tsx');
  assert.match(scope, /usePermissionsFor\(entities\)/u,
    '范围提供者必须从角色权限中选择可读的时间轴');
  assert.match(scope, /scopingFieldOf\(entity, permissions\[entity\]\?\.readableFields \?\? \[\]\)/u);
  assert.match(scope, /records\.some\(record => Object\.prototype\.hasOwnProperty\.call\(record, declared\.name\)\)/u,
    '服务端投影掉日期列后，记录不能再被这个不可读字段过滤为空');
  assert.match(grid, /usePermissionsFor\(entities\)/u,
    '经营日历也必须遵守同一份字段投影');
  assert.match(grid, /scopingFieldOf\(entity, permissions\[entity\]\?\.readableFields \?\? \[\]\)/u);
});

test('一页一个范围：五个面板都从同一次调用取数', async () => {
  const summary = await structure('dashboard-summary.tsx');
  const view = await structure('dashboard-view.tsx');
  // 汇总带四个面板全部经由 usePanelRecords，而范围只在那里取一次。
  // 未过滤的那一份被留了个名字（`all`），因为「本月 0，别的月有」这句话只有拿着它才答得出
  // —— 见 `emptyMonthNote`。取范围仍然只有这一次。
  //
  // 钉的是这三件事本身，不是它们当时的那几行字面：范围取一次、未过滤的那一份留了名、
  // 筛月份就在这里发生。`metric.query` 让 `all` 多了一条来源（声明式查询返回 `{records}`，
  // 而不是数组），三条性质一条没变，而钉死行文的那一版会因为一次正当的改动就变红。
  assert.match(summary, /const scope = useMonthScope\(\);/u);
  assert.match(summary, /const all: readonly DomainRecord\[\] =/u,
    '未过滤的那一份必须留个名字，emptyMonthNote 只有拿着它才答得出「别的月有」');
  assert.match(summary, /const narrowed = useScopedRecordFilters\(entity, all\);/u);
  assert.match(summary, /const \{ records, scoped \} = scopeToMonth\(entity, narrowed, scope\);/u);
  // 两条取数路径都要落回同一个 `all`，否则带查询的瓦片会绕过月份范围。
  assert.match(summary, /filtered\.data\?\.records \?\? \[\]/u);
  assert.match(summary, /unfiltered\.data \?\? \[\]/u);
  // 切状态的查询不进月份（`queryNarrowsLifecycle`）：那时 `scoped` 是 false，注释也跟着不写。
  assert.match(summary, /emptyNote: emptyMonthNote\(entity, all, (?:lifecycleQueue \? false : )?scoped, records\.length, scope\)/u,
    '空月说明必须与瓦片取数同源，否则它说的月份和页面停的月份会对不上');
  assert.equal((summary.match(/useMonthScope\(\)/gu) ?? []).length, 1,
    '范围只能在 usePanelRecords 里取一次，多取一处就是多一个可能不一致的月份');
  // 实体卡在同一页上，必须也被筛——否则卡片列出全部记录、头上的瓦片只数一个月，
  // 两者差的正好是让读者两个都不信的那个量。
  // `records` is what the card draws and it is now one step further along: the month scope
  // answers first, then the region's own state slice narrows it (「未处理队列」 beside
  // 「历史订单」 over one entity). Both halves are pinned, so a change that dropped either
  // one still fails here.
  assert.match(view, /const narrowed = useScopedRecordFilters\(entity, listing\.data \?\? \[\]\);/u);
  assert.match(view, /const \{ records: inScope, scoped \} = scopeToMonth\(entity, narrowed, scope\);/u);
  assert.match(view, /const records = sliceField\s*\? inScope\.filter/u);
  // 提供者包住整页，控件在页头。
  assert.match(view, /<MonthScopeProvider entities=\{view\.timeScope === 'all' \? \[\] : entities\}>/u);
  assert.match(view, /<MonthScopeBar \/>/u);
});

test('打开月份是派生的，直到读者自己选过——之后不再被 refetch 推走', async () => {
  const source = await structure('month-scope.tsx');
  // `useState(openingMonth(...))` 会把「用空数组算出来的答案」冻住，因为记录是第一次渲染
  // 之后才到的。反过来，用 effect 每次重算，会在查询刷新时把页面从读者脚下挪走。
  assert.match(source, /const \[chosen, setChosen\] = useState<Date \| null>\(null\);/u);
  assert.match(source, /const month = chosen \?\? openingMonth\(/u);
  assert.doesNotMatch(source, /useEffect/u, '这里不需要 effect，派生即可');
});

test('三个控件都是真按钮，「返回本月」在本月时是 disabled 而不是消失', async () => {
  const source = await structure('month-scope.tsx');
  const stepper = source.slice(source.indexOf('export function MonthStepper'));
  // 每个都要有 handler：没有 handler 的按钮正是 inert 闸门在抓的东西。
  assert.equal((stepper.match(/onClick=\{\(\) =>/gu) ?? []).length, 3);
  assert.match(stepper, /onChange\(shiftMonth\(month, -1\)\)/u);
  assert.match(stepper, /onChange\(shiftMonth\(month, 1\)\)/u);
  assert.match(stepper, /onChange\(startOfMonth\(new Date\(\)\)\)/u);
  // 「返回本月」在本月时必须**不渲染**，而不是 disabled。第一版渲染成 disabled，直接把三个
  // 页面整页踢出浏览器审计：CONTROL_BASE 带 `disabled:pointer-events-none`，Playwright 的
  // `locator.click()` 要等元素可交互，永远等不到，5 秒超时 →
  // `delivery-schedule / visit-schedule / sales-dashboard could not be audited`。
  assert.doesNotMatch(stepper, /disabled=/u,
    '不能有 disabled 控件——闸门点它会超时，整页审计作废');
  assert.match(stepper, /\{!current && \(/u);
  // 前后箭头始终在，所以无论翻到哪个月，回本月都只有一步。
  const arrows = stepper.slice(0, stepper.indexOf('{!current &&'));
  assert.match(arrows, /shiftMonth\(month, -1\)/u);
  assert.match(arrows, /shiftMonth\(month, 1\)/u);
  // 图标按钮必须有可读的名字，否则屏幕阅读器上就是两个没有名字的按钮。
  assert.match(stepper, /aria-label=\{COPY\.previous\}/u);
  assert.match(stepper, /aria-label=\{COPY\.next\}/u);
  // 月份标题必须自报是「当前周期」。浏览器那一轮在控件所在区域里按
  // `[data-temporal-period], [data-current-period], time, [aria-current="date"]` 找周期；
  // 标题不声明，它就落到瓦片上的 <time> 上，把「更新于 此刻」当成本页周期——那个当然不随
  // 月份变，于是报 `period-did-not-change`。
  assert.match(stepper, /data-temporal-period=\{monthCaption\(month\)\}/u);
  // 触控地板来自 CONTROL_BASE，不能自己拼 class 绕开。纯图标按钮走 ICON_ACTION：
  // CONTROL_BASE 只钉了 44px 的高，`px-2` 包一个 size-4 图标横向只有 32px，而验收评审
  // 量到的正是「月份箭头宽度只有32px」——宽度的地板必须跟高度一样长在 token 里。
  assert.match(stepper, /className=\{ICON_ACTION\}/u);
  assert.doesNotMatch(stepper, /cn\(QUIET_ACTION, 'px-2'\)/u,
    '图标按钮不能再退回没有宽度地板的写法');
  assert.match(stepper, /cn\(SECONDARY_ACTION, 'ms-1'\)/u);
});

test('新鲜度是 <time>，不是会被读成命令的裸 span', async () => {
  const source = await structure('dashboard-summary.tsx');
  // 浏览器采集器的 inertAction 检查读的是叶子 span/div/p/small/strong，且正则要求文本
  // **以**命令动词开头、长度不超过 21 字。「更新于 此刻」以「更新」开头，所以这一行的
  // 第一版在闸门首跑时就报了 `inertActionFailures::更新于 此刻`。<time> 不在那个选择器里，
  // 理由和 <li> 一样：时间戳是内容，不是控件。
  assert.match(source, /<time dateTime=\{new Date\(lastTouched\)\.toISOString\(\)\} className=\{BODY_MUTED\}>/u);
  const tile = source.slice(source.indexOf('function StatTile'), source.indexOf('// One figure the pack asked for'));
  assert.doesNotMatch(tile, /<span className=\{BODY_MUTED\}>\{COPY\.freshness/u,
    '新鲜度不能退回裸 span——那正是被闸门抓到的那一版');
});

test('日历的月份可以被切换，且切换驱动的就是网格拿到的那个 month', async () => {
  const source = await structure('entity-view-adapters.tsx');
  const view = source.slice(source.indexOf('export function CalendarView'));
  assert.match(view, /const month = chosen \?\? openingMonth\(calendarRecords\.map\(entry => entry\.date\)\);/u);
  assert.match(view, /<MonthStepper month=\{month\} onChange=\{setChosen\}/u);
  assert.match(view, /month=\{month\}/u, '网格拿到的必须是同一个 month');
});

test('整页没有任何可筛实体时，不画一个筛不动任何东西的控件', async () => {
  const source = await structure('month-scope.tsx');
  // 第一版只看锚点（entities[0]）。一个自身没有日期字段、但其它面板有的页面会失去范围；
  // 反过来，一个哪个实体都没有日期字段的页面会画出一排点了什么都不变的按钮——浏览器
  // 那一轮报的正是 `上一月:result-did-not-change`。
  assert.match(source, /const anchor = entities\.find\(entity =>[\s\S]*?scopingFieldOf\(entity, permissions\[entity\]\?\.readableFields \?\? \[\]\)\) \?\? '';/u);
  assert.match(source, /if \(!field\) return <>\{children\}<\/>;/u,
    '没有可筛实体时必须完全不提供范围，而不是提供一个空范围');
});

test('范围内的空态说出是哪个月，否则「控件动没动」在页面上不可见', async () => {
  const empty = await structure('empty-state.tsx');
  const view = await structure('dashboard-view.tsx');
  assert.match(empty, /note\?: string;/u);
  assert.match(empty, /\{note \? `\$\{COPY\.noteLead\(note\)\} ` : ''\}/u);
  // 卡片必须同时给出「这是筛出来的空」和「筛的是哪个月」。少了月份，一月的空和二月的空
  // 在页面上是同一句话，读者拿不到控件生效的证据，采集器 diff 出来的事实也完全相同。
  assert.match(view, /reason=\{scoped && scope \? 'filtered' : 'empty'\}/u);
  assert.match(view, /note=\{scoped && scope \? monthCaption\(scope\.month\) : undefined\}/u);
});

test('经营日历读整条经营链，而不是只读 entities[0]', async () => {
  const grid = await structure('month-grid.tsx');
  // 一天里的宴会订单、服务任务和预订订单是同一天的活儿、同一周的形状。只画一个实体那是
  // 排期表不是总览——而这个渲染器里其它每个面板都止步于 entities[0]，因为 hook 不能对
  // 长度会变的列表循环调用。`useRecordsAcross`（trpc.useQueries）是这里唯一的出口。
  assert.match(grid, /const dated = entities\.filter\(entity =>[\s\S]*?scopingFieldOf\(entity, permissions\[entity\]\?\.readableFields \?\? \[\]\)\);/u);
  assert.match(grid, /const byEntity = useRecordsAcross\(dated\);/u);
  // 先筛后查，不是先查后筛：每个没有日期字段的实体都会多发一次请求。
  assert.ok(grid.indexOf('const dated =') < grid.indexOf('useRecordsAcross(dated)'));
  // 没有月份、或没有一个实体有日期字段时，整块不渲染——月份控件也是同一个条件，
  // 所以一页不会只有其中之一。
  assert.match(grid, /if \(!scope \|\| dated\.length === 0\) return null;/u);
});

test('日历条目用记录自己的 id，不用合成 id', async () => {
  const grid = await structure('month-grid.tsx');
  // `ScheduleCalendar` 把它盖到 `data-record-id` 上，而每一轮审计都把那个读成记录身份。
  // 合成的 `${entity}:${id}` 是在断言一条并不存在的记录。
  assert.match(grid, /id: String\(record\.id\),/u);
  // 只看代码：文件头的注释里会写出被否决的那个合成写法，断言不能把解释当成实现。
  const code = grid.split('\n').filter(line => !line.trim().startsWith('//')).join('\n');
  assert.doesNotMatch(code, /\$\{entity\}:\$\{/u);
});

test('日历里的每一条都点得开，被截断的那半截也读得到', async () => {
  const grid = await structure('month-grid.tsx');
  // 交付到手上的那一版把每条画成 `truncate` 的 `<p>`：格子里印着「宴会销售机会 · 张…」，
  // 点不开，而被省略的那半截在整页上没有第二个地方能读到。同一条记录在 CalendarView 的
  // 日历里早就是能点开详情的控件 —— 只有仪表盘这条带子不是。
  //
  // 原语的默认分支才是画死文字的那一支：不传 `renderRecord`，`ScheduleCalendar` 自己画
  // 一段 `truncate` 的 `<p>`。所以断言的是「这个 prop 被传了」，不是「文件里有个按钮」。
  assert.match(grid, /renderRecord=\{record => \{/u,
    '不传 renderRecord 时原语画的是一段读不全也点不开的文字');
  const chip = grid.slice(grid.indexOf('function DayEntryButton'));
  assert.match(chip, /data-record-detail-target=\{entry\.id\}/u,
    '条目要带上适配器里那颗按钮同一个标记，浏览器 QA 按它找详情入口');
  assert.match(chip, /title=\{entry\.label\}/u,
    '截断的那半截至少要在悬停时读得到');
  assert.match(chip, /\bmin-h-11\b/u, '它现在是控件，44px 是闸门不是偏好');
  assert.match(chip, /FOCUS_RING/u, '没有焦点环的按钮对键盘是不存在的');
  // 而且是 `data-action="select"` 之外的标记：那个是浏览器 QA 的 UPDATE_ENTRY_SELECTOR
  // 头一项，带上它这颗会被当成编辑入口点开一个只读对话框。
  assert.doesNotMatch(chip, /data-action="select"/u);
  // 议程（窄视口）读的是同一批条目，画的也必须是同一颗控件 —— 否则手机上还是死文字。
  assert.match(grid, /<DayEntryButton entry=\{entry\} onOpen=\{onOpen\} className="text-sm" \/>/u);
  assert.doesNotMatch(grid, /<li key=\{item\.id\} className="truncate text-sm">/u);
});

test('点开的是这一条自己的实体，不是页面上的第一个实体', async () => {
  const grid = await structure('month-grid.tsx');
  // 这条带子横跨整条经营链：一天里可能同时有宴会订单和预订订单。对话框问的是
  // 「哪个实体的哪条记录」，而条目的 id 只答了后半个问题，所以实体跟着条目走。
  // 拿 entities[0] 去开，是这个渲染器里已经修过三次的那一类缺陷。
  assert.match(grid, /entity=\{viewing\.entity\}/u);
  assert.match(grid, /record=\{viewing\.record\}/u);
  assert.doesNotMatch(grid, /entity=\{entities\[0\]\}/u);
  // 有记录时才挂载：对话框按实体读权限、字段和生命周期，空实体名会让它对着
  // 一个不存在的实体发问。
  assert.match(grid, /\{viewing && \(/u);
  // hook 在两处提前 return 之上。
  assert.ok(grid.indexOf('useState<DayEntry | null>') < grid.indexOf('if (!scope ||'),
    'useState 落在提前 return 之后就是有条件调用 hook');
});

test('一天几条的上限跟着条目的高度走', async () => {
  const grid = await structure('month-grid.tsx');
  const cap = Number(/const LEGIBLE_ENTRIES_PER_DAY = (\d+);/u.exec(grid)?.[1]);
  // 预算是那 ~300px 的格子高度，不是那个数字。条目从一行 20px 的文字变成 44px 的控件时，
  // 数字不跟着改，等于留着那句话、丢掉它承诺的东西 —— 十二条 44px 是 530px，
  // 七行就是 3,700px 的日历，正是「经营日历成为首页主角」那条 P1。
  assert.ok(cap >= 4 && cap <= 7, `一天 ${cap} 条 × 44px 已经不是一块读得动的带子`);
});

test('星期行和宽度地板只有一份定义', async () => {
  const scope = await structure('month-scope.tsx');
  const adapters = await structure('entity-view-adapters.tsx');
  assert.match(scope, /export const WEEKDAY_LABELS = \[/u);
  assert.match(scope, /export const CALENDAR_MIN_WIDTH = 'min-w-\[52rem\]';/u);
  // 两份拷贝就是两次机会让同一个产品对「周一叫什么」自相矛盾——而这两个常量当初被显式
  // 传进原语，正是因为原语默认写死中文。
  assert.doesNotMatch(adapters, /^const WEEKDAY_LABELS = \[/mu, '适配器里还留着副本');
  assert.doesNotMatch(adapters, /^const CALENDAR_MIN_WIDTH =/mu, '适配器里还留着副本');
  assert.match(adapters, /CALENDAR_MIN_WIDTH, MonthStepper, openingMonth, WEEKDAY_LABELS,/u);
});

test('多实体取数走 trpc.useQueries，且备忘键不是数组本身', async () => {
  const records = await readFile(
    await templateFile('client/src/business/records.ts'), 'utf8',
  );
  // 查询本身在 `useListsAcross` 里 —— `useRecordsAcross` 和 `useRelationLabelSources` 共用
  // 那一次订阅。拆开是因为后者要知道「答复到了没有」,而前者不该为此改签名(它有两个调用者)。
  // 断言跟着实现走:一次 `useQueries`,两个读法。
  const shared = records.slice(records.indexOf('function useListsAcross'));
  const body = shared.slice(0, shared.indexOf('\n}\n'));
  assert.match(body, /trpc\.useQueries\(/u);
  // 两个读法都不自己订阅 —— 各订阅一次就是同一份数据取两遍。`useRelationOptions` 另有它自己
  // 的一处 `useQueries`,所以这里数的是这两个函数体,不是整个文件。
  for (const name of ['useRecordsAcross', 'useRelationLabelSources']) {
    const fn = records.slice(records.indexOf(`export function ${name}`));
    assert.doesNotMatch(
      fn.slice(0, fn.indexOf('\n}\n')),
      /trpc\.useQueries\(/u,
      `${name} 应当走 useListsAcross,而不是自己再订阅一次`,
    );
  }
  // `entities` 几乎每次渲染都是新数组（通常是契约的一次 filter），把它当依赖的备忘永远不成立。
  assert.match(body, /const key = entities\.join\('\|'\);/u);
  assert.match(body, /\], \[key\]\);/u);
  // 和 useRelationOptions 同一条理由：results 每次渲染都是新数组，真正会变的是 dataUpdatedAt。
  assert.match(body, /const stamp = results\.map\(result => result\.dataUpdatedAt \?\? 0\)\.join\('\|'\);/u);
});

// 「日历带在走势之前」是当时的排法,不是一条规则,而它排在那里的代价是量得出来的:
// 一整月的七列网格为十二条订单铺了一屏,压在这一页真正的答案(走势与构成)上面。业界那套
// 后台仪表盘的读法是「先回答一切还好吗 → 生意怎么样 → 由什么构成 → 细节靠下钻」,而
// 「这些事落在哪几天」是最后那一档。
//
// 仍然钉的是这条带子和读数的先后 —— 它是月份范围的下游,不能跑到瓦片上面去,否则读者先看到
// 一个月的格子、再看到这个月有多少条。以及它必须还在这一页上(整块被删掉时这条要红)。
test('日历带在读数之后,且随同一个范围走', async () => {
  const view = await structure('dashboard-view.tsx');
  assert.match(view, /<MonthGridBand entities=\{entities\} \/>/u);
  const tiles = view.indexOf('<SummaryTiles');
  const gridAt = view.indexOf('<MonthGridBand');
  assert.ok(tiles > -1 && gridAt > tiles,
    '顺序是「有多少 → …… → 哪几天」，日历带在瓦片之后');
  // 而实体卡在它之后:日历是这一页的上下文,不是它的明细。
  assert.ok(view.indexOf('{sections.length > 0 ? (') > gridAt,
    '底部的实体卡格仍然排在日历之后');
});

// 一个按月组织的实体，月份列存的是 `2026-01` 这样的字符串，类型只能是 text——它本来就是
// 文本。于是每一处问 `isDateField(field.type)` 的面板都看不见这一列：瓦片标着「全部」，
// 底下的台账跟着月份走，同一页上出现两个口径；趋势卡要一根时间轴，也找不到。交付后评审
// 把两件事都记了下来：「月份筛选只影响部分数据」和「月份字段被建模为普通文本，趋势组件
// 无法识别」。按值认，不按名认，所以在列里不是月份的产品上不会误伤。
import { isPeriodColumn, periodOf } from '../template-fragment/structures/month-window.ts';

test('月份字面量认得出，而年份被撑大的那种写法认不出', () => {
  assert.equal(periodOf('2026-01')?.getFullYear(), 2026);
  assert.equal(periodOf('2026-01')?.getMonth(), 0);
  assert.equal(periodOf('2025-5')?.getMonth(), 4);
  assert.equal(periodOf('2026年1月')?.getMonth(), 0);
  assert.equal(periodOf('2026/12')?.getMonth(), 11);
  // `new Date('202601')` 是公元 202601 年。含糊的六位数一律不认，否则整列记录会被推到
  // 二十万年后，每个月都空。
  assert.equal(periodOf('202601'), null);
  assert.equal(periodOf('2026-13'), null);
  assert.equal(periodOf(''), null);
  assert.equal(periodOf(null), null);
  assert.equal(periodOf('张三'), null);
});

// `nocode data` 自己造的那种月份。月度台账按年拆成两份文件、两份都写 月份 = 1…12,
// `attachment-data.md` 教的辨别办法就是 `identityColumns: [year, 月份]` 走默认的
// `identityJoin`,并把结果原样写成 `2025 · 1月` 和 `2026 · 1月`。也就是说,这个技能
// 唯一一处教人怎么建「本身就是时间轴」的实体,造出来的恰好是这个函数不认的形状。
// 实测一份交付的行政运营控制台:32 条月度费用、`period` 存着 `2026 · 1`、
// `timelineFieldOf` 找不到时间列、趋势卡不画,评审记的是「首页缺少真正的趋势可视化」。
test('identityJoin 拼出来的月份也认得出', () => {
  assert.equal(periodOf('2025 · 1月')?.getFullYear(), 2025);
  assert.equal(periodOf('2025 · 1月')?.getMonth(), 0);
  // 年份来自 `constants`、月份来自列,没有「月」字的那一种 —— 就是那次交付里的原样。
  assert.equal(periodOf('2026 · 1')?.getMonth(), 0);
  assert.equal(periodOf('2026 · 12')?.getMonth(), 11);
  // 放宽的是分隔符,不是月份范围:第 13 个月还是不认,否则一列小数会被读成月份。
  assert.equal(periodOf('2026 · 13'), null);
  assert.equal(periodOf('2026 · 0'), null);
});

test('多数行是月份才算月份列', () => {
  const rows = [{ m: '2025-01' }, { m: '2025-02' }, { m: '' }, { m: '2025-03' }];
  assert.equal(isPeriodColumn(rows, 'm'), true);
  // 一列名字、一列金额、一列偶然写着月份的备注，都不是时间轴。
  assert.equal(isPeriodColumn([{ n: '张三' }, { n: '李四' }], 'n'), false);
  assert.equal(isPeriodColumn([{ a: 1200 }, { a: 980 }], 'a'), false);
  assert.equal(
    isPeriodColumn([{ note: '2025-03 补录' }, { note: '无' }, { note: '无' }], 'note'),
    false,
  );
  // 整列为空不是月份列——否则一个从没填过的字段会把整页筛成 0 条。
  assert.equal(isPeriodColumn([{ m: '' }, { m: null }], 'm'), false);
});

test('月份列喂筛选和趋势，但不喂日历', async () => {
  const scope = await structure('month-scope.tsx');
  const grid = await structure('month-grid.tsx');
  // 日历把记录放在第 12 天上；一个只说到月的列没有「第几天」，整年记录会全落在 1 号。
  // 所以月历带仍然只问 scopingFieldOf（声明的日期列），这条边界是有意的。
  assert.match(grid, /scopingFieldOf\(entity, permissions\[entity\]\?\.readableFields \?\? \[\]\)/u);
  assert.doesNotMatch(grid, /timelineFieldOf/u,
    '月历不能接受只到月精度的列：那会把一整年记录堆在每月 1 号');
  assert.match(scope, /isPeriodColumn\(records, field\.name\)/u);
  // 配置型实体依旧没有时间轴，这条短路在新的共用点上也要在。
  const timeline = scope.slice(scope.indexOf('export function timelineFieldOf'));
  assert.match(timeline, /settings-aggregate/u);
});

test('经营日历过密时不画：它是自动加上去的，不是被声明的页面', async () => {
  const grid = await structure('month-grid.tsx');
  assert.match(grid, /const LEGIBLE_ENTRIES_PER_DAY = \d+;/u);
  assert.match(grid, /if \(busiestDay > LEGIBLE_ENTRIES_PER_DAY\) return null;/u);
  // 按最忙的一天算，不按整月总量：一家酒店一个月 300 单摊到 30 天仍然读得动，
  // 而 2,225 条费用里最忙一天 74 条，那已经不是日历。
  assert.match(grid, /entry\.date\.getDate\(\)/u);
});

test('每一行的编辑和删除都带上这条记录的身份', async () => {
  const utils = await structure('action-utils.ts');
  assert.match(utils, /export function recordActionName\(/u);
  for (const name of ['entity-list-view.tsx', 'record-cards.tsx', 'dashboard-view.tsx']) {
    const source = await structure(name);
    assert.match(source, /aria-label=\{recordActionName\(COPY\.edit, entity, record\)\}/u,
      `${name}: 行内编辑必须有按记录区分的可读名`);
    assert.match(source, /aria-label=\{recordActionName\(COPY\.delete, entity, record\)\}/u,
      `${name}: 行内删除必须有按记录区分的可读名`);
  }
});

test('构成卡跟着同一个月份，并且没有构成时一行都不画', async () => {
  const summary = await structure('dashboard-summary.tsx');
  const card = summary.slice(summary.indexOf('export function CompositionCard'));
  // 和这一页每块面板同一条月份：口径不一致正是这次评审 数据口径 4/15 的成因。
  assert.match(card, /usePanelRecords\(entity\)/u);
  assert.match(card, /windowSuffix\(scoped, scope\)/u);
  // 判定来自共用的 compositionOf，组件里不再有第二份私有规则。
  assert.match(card, /compositionOf\(/u);
  assert.doesNotMatch(card, /isGrandTotal\(/u, '构成规则只能有一处定义');
  // 不是构成、无权读、还在加载，一律不画，而不是画一个空框。
  assert.match(card, /if \(!composition \|\| denied\) return null;/u);
  assert.match(card, /if \(isPending \|\| rows\.length < 2 \|\| whole <= 0\) return null;/u);
  // 分母是画出来的那几项，不是总计列：两者不一定相等，而加不到 100% 的一列占比会被
  // 读成算错了。
  assert.match(card, /rows\.reduce\(\(sum, row\) => sum \+ row\.value, 0\)/u);
  const view = await structure('dashboard-view.tsx');
  assert.match(view, /<CompositionCard key=\{entity\} entity=\{entity\} \/>/u);
});

// 「本月 0」和「一条都没有」是两件事,而一张写着 0 的卡把它们说成同一件。
// 交付的 HR 首页 2026-08 同时显示「面试 0」与「面试中 3」,两个数都对 —— 面试排到了未来。
test('被月份限定的 0 要说出总数和行所在的月份', async () => {
  const { emptyMonthDetail } = await import(
    '../template-fragment/structures/month-window.ts');
  const sept = [new Date(2026, 8, 3), new Date(2026, 8, 14), new Date(2026, 8, 20)];
  assert.deepEqual(emptyMonthDetail(sept), { total: 3, month: '2026-09' });
  // 一条都没有 → 没什么可补充的。
  assert.equal(emptyMonthDetail([]), null);
  // 有记录但一个日期都解析不出来 → 只说总数,不编月份。
  assert.deepEqual(emptyMonthDetail([null, null]), { total: 2, month: null });
  // 与开局月份同源:多数行所在的那个月,正是切换器会停的那个月。
  const { openingMonth } = await import('../template-fragment/structures/month-window.ts');
  const busiest = openingMonth(sept);
  assert.equal(`${busiest.getFullYear()}-${String(busiest.getMonth() + 1).padStart(2, '0')}`,
    emptyMonthDetail(sept).month);
});

// 两张柱图此前都是没有可访问名、也没有等价数据的 `<svg>`：读屏用户得到的只有「图形」两个字。
test('柱图有名字，也有一句念得出来的等价数据', async () => {
  const { chartAccessibleText } = await import(
    '../template-fragment/structures/trend-series.ts');
  const few = [{ label: '8月', value: 3 }, { label: '9月', value: 24 }];
  const text = chartAccessibleText('面试 · 走势', few);
  assert.match(text, /面试 · 走势/u);
  assert.match(text, /8月 3/u);
  assert.match(text, /9月 24/u);
  // 桶多了不逐个念：首、尾、峰值——一个看得见的人扫一眼柱图得到的也是这三样。
  const many = Array.from({ length: 12 }, (unused, index) => ({
    label: `${index + 1}月`, value: index === 6 ? 99 : index,
  }));
  const long = chartAccessibleText('投递 · 走势', many);
  assert.match(long, /1月 0/u);
  assert.match(long, /12月 11/u);
  assert.match(long, /峰值 7月 99/u);
  assert.ok(!long.includes('5月'), `不该逐个念完：${long}`);
  // 一个桶都没有时只剩标题，不编数字。
  assert.equal(chartAccessibleText('空', []), '空');
});

// —— 定位月份的那一列不能是出生日期 ————————————————————————————————————
//
// `scopingFieldOf` 取「第一个声明出来的日期字段」,在一份名册上就是作者先写了哪一个。一份
// 交付的实验室控制台把 `dateOfBirth` 写在 `visitDate` 前面,月份条于是按出生月份筛患者:
// 首页在八月数出 0 位患者,旁边的患者页列着十二条八月就诊。TrendCard 读的是同一处,所以
// 这台控制台唯一的时间序列是一张出生年份直方图。
test('出生日期不是记录自身的时间，有别的日期时让位', async () => {
  const { recordDateField, isSubjectDate } = await import('../template-fragment/structures/month-window.ts');

  // 转录里那份患者实体的日期列，原样顺序。
  assert.equal(recordDateField([
    { name: 'dateOfBirth', label: 'Date of birth · تاريخ الميلاد' },
    { name: 'visitDate', label: 'Visit date · تاريخ الزيارة' },
  ])?.name, 'visitDate');
  assert.equal(recordDateField([
    { name: 'birthday', label: '出生日期' },
    { name: 'admittedAt', label: '入院日期' },
  ])?.name, 'admittedAt');

  // 只有主体属性日期时没有月份锚：一份只有入职日期的员工名册曾把首页开在最近一次入职的月份，
  // 「员工人数」按入职月过滤后印 1 而名册列着 12 人。名册没有「发生在哪个月」的事实。
  assert.equal(recordDateField([{ name: 'dateOfBirth', label: '出生日期' }]), undefined);
  assert.equal(recordDateField([{ name: 'hireDate', label: '入职日期' }]), undefined);
  assert.equal(isSubjectDate({ name: 'hireDate', label: '入职日期' }), true);
  // 入职是主体属性，但一条记录自己的日期仍然优先于它、也不受它影响。
  assert.equal(recordDateField([
    { name: 'hireDate', label: '入职日期' },
    { name: 'workDate', label: '考勤日期' },
  ])?.name, 'workDate');
  // 一列日期都没有时没有答案，而不是编一个出来。
  assert.equal(recordDateField([]), undefined);
  // 其余一切不动：第一条就是答案，顺序仍然是作者声明的顺序。
  assert.equal(recordDateField([
    { name: 'visitDate', label: '就诊日期' },
    { name: 'dischargedAt', label: '出院日期' },
  ])?.name, 'visitDate');

  assert.equal(isSubjectDate({ name: 'dateOfBirth', label: 'Date of birth' }), true);
  assert.equal(isSubjectDate({ name: 'visitDate', label: '就诊日期' }), false);
  assert.equal(isSubjectDate({ name: 'issuedAt', label: '签发日期' }), false);

  // 两个排除项，各自都有实测代价，见 month-window.ts 的注释。
  // `发`**`生日`**`期` 是一次子串碰撞：一份台账把它判成出生日期，首页开在 1981 年、
  // 四张瓦片全印 ¥0.00，而每一道静态门都是绿的。这里漏掉它，同一件事会在月份范围上重演。
  assert.equal(isSubjectDate({ name: 'occurredOn', label: '发生日期' }), false);
  // 生日宴是一场宴会，不是一个生日。
  assert.equal(isSubjectDate({ name: 'bookedAt', label: '生日宴日期' }), false);
  // 大小写：词表没有 `i` 标志，靠调用点先小写；少了那一步 dateOfBirth 的大写 B 匹配不上。
  assert.equal(isSubjectDate({ name: 'DOB', label: '' }), true);
  assert.equal(recordDateField([
    { name: 'occurredOn', label: '发生日期' },
    { name: 'settledOn', label: '结算日期' },
  ])?.name, 'occurredOn', '发生日期是这条记录自己的时间，不能被让位');
});

// 这份词表在仓库里有两份拼写，而且只能有两份一样的拼写：`fixtures.mjs` 是构建脚本，
// `month-window.ts` 要编译进产物，谁也 import 不了谁。标定过的是前者，所以以它为准；
// 改了一处而没改另一处，这条会红。
test('生日词表的两处拼写逐字相同', async () => {
  const fragment = await readFile(
    path.join(ROOT, 'template-fragment/structures/month-window.ts'), 'utf8',
  );
  const fixtures = await readFile(path.join(ROOT, 'scripts/fixtures.mjs'), 'utf8');
  // `dob` 之后允许再跟别的语言的词(nascimento / doğum …):钉的是「两处一样」,不是「只有这几个词」。
  const pattern = /\/出生\|生日\(\?![^/]*\)\|birth\(\?![^/]*\)\|dob[^/]*\/u/u;
  const inFragment = fragment.match(pattern);
  const inFixtures = fixtures.match(pattern);
  assert.ok(inFragment, 'month-window.ts 里找不到生日词表');
  assert.ok(inFixtures, 'fixtures.mjs 里找不到生日词表');
  assert.equal(inFragment[0], inFixtures[0]);
});

// 判据必须只有一处：month-scope.tsx 是 .tsx，跑不了 node --test，两处各写一遍词表
// 就会有一天只改对一处。
test('scopingFieldOf 调用共用判据，而不是自己再写一遍', async () => {
  const scope = await structure('month-scope.tsx');
  assert.match(scope, /return recordDateField\(dates\);/u);
  assert.doesNotMatch(scope, /出生\|生日\|birth/u, '词表只在 month-window.ts 里');
});

test('undated disclosure preserves missing and invalid dates without assigning them to a month', async () => {
  const { recordsWithoutDate } = await import('../template-fragment/structures/month-window.ts');
  assert.equal(typeof recordsWithoutDate, 'function');
  const rows = [{ id: 'dated', at: '2026-09-03' }, { id: 'missing' }, { id: 'empty', at: '' }, { id: 'invalid', at: 'bad-date' }];
  assert.deepEqual(recordsWithoutDate(rows, 'at').map(row => row.id), ['missing', 'empty', 'invalid']);
  assert.deepEqual(recordsInMonth(rows, 'at', new Date('2026-09-01')).map(row => row.id), ['dated']);
});

// 一条日期为空的记录不在任何一个月里，而月份箭头到不了「没有月份」。
//
// `emptyMonthNote` 只在面板读到 **0** 时说话。「7 条里 6 条没有日期」这一档瓦片读到的是 1，
// 于是一句话都没有：数字标着「本月」，旁边的列表有 7 行，读者既没有信号也没有路径。
// 卡片那一面早有 `<details data-undated-entity>` 把这些行列出来——写好了，只接了一个面
// （`recordsWithoutDate` 的调用点在 `dashboard-view.tsx` 有、`dashboard-summary.tsx` 没有）。
test('不属于任何月的行：瓦片这一面也要开口，不是只有卡片有', async () => {
  const source = await structure('month-scope.tsx');
  assert.match(source, /export function undatedNote\(/u);
  // 与 `emptyMonthNote` 互补：那条要求 `visible > 0` 时闭嘴，这条不看 visible。
  const fn = source.slice(source.indexOf('export function undatedNote('),
    source.indexOf('export function emptyMonthNote('));
  assert.ok(!/visible/u.test(fn), 'undatedNote 不许看 visible —— 那正是漏掉这一档的原因');
  assert.match(fn, /recordsWithoutDate\(all, field\.name\)/u, '数的必须是真实那个判定');
  assert.match(fn, /if \(!scope \|\| !scoped \|\| all\.length === 0\) return null;/u,
    '没有月份范围、或这个实体本来就不进月份时不许说话');

  const summary = await structure('dashboard-summary.tsx');
  assert.match(summary, /undatedNote: undatedNote\(entity, all, lifecycleQueue \? false : scoped, scope\)/u,
    '与 emptyNote 用同一个 lifecycleQueue 判定，两条注记不能对同一张瓦片各说各话');
  assert.match(summary, /data-undated-count=\{metric\.entity\}/u, '要有取证锚点');
  // 两张瓦片一起接,不是只接声明了 `metrics` 的那条路 —— 契约没有 `metrics` 时
  // `SummaryTiles` 落到 `StatTile`,而语料里绝大多数包是这一条路。只接一张就是把
  // 「helper 只接了一端」这个缺陷照原样又犯一次。
  assert.match(summary, /data-undated-count=\{entity\}/u, 'StatTile 这一面也要接');
  assert.equal((summary.match(/undatedNote: undated,/gu) ?? []).length, 2,
    '两张瓦片都要从 usePanelRecords 取这条注记');
});

test('两个面的措辞逐字相同，否则同一批记录被读成两件事', async () => {
  const scope = await structure('month-scope.tsx');
  const view = await structure('dashboard-view.tsx');
  // 段落到那一个 pick 的收尾为止，不是固定字节数 —— month-scope 里紧跟着的就是
  // `allTime: pick({…})`，多取一点就会把「全部」读成这条的译文。
  const localesOf = source => {
    const from = source.indexOf('undatedLabel: pick({') >= 0
      ? source.indexOf('undatedLabel: pick({')
      : source.indexOf('pick({', source.indexOf('data-undated-entity'));
    const segment = source.slice(from, from + source.slice(from).indexOf('})'));
    return new Map([...segment.matchAll(/["']?([a-z]{2}(?:-[A-Z]{2})?)["']?\s*:\s*(['"])(.*?)\2/gu)]
      .map(m => [m[1], m[3]]));
  };
  const a = localesOf(scope);
  const b = localesOf(view);
  assert.ok(a.size >= 14, `month-scope 只有 ${a.size} 个语种`);
  // 取不到就是空 Map，下面那个循环会一条都不比 —— 空转的绿比红更糟。
  assert.ok(b.size >= 14, `dashboard-view 只取到 ${b.size} 个语种，取段错了`);
  for (const [locale, text] of b) {
    if (!a.has(locale)) continue;
    assert.equal(a.get(locale), text, `${locale} 两面措辞不一致`);
  }
});
