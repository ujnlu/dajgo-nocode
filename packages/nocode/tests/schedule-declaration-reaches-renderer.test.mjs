import assert from 'node:assert/strict';
import test from 'node:test';
import { readFile } from 'node:fs/promises';
import { pageSurfaces } from '../scripts/prd-draft.mjs';

// `temporal-calendar-view.tsx` 已经把 rubric 逐字要求的东西实现完了 —— `maxItemsPerDay ?? 6`
// 就是那个 6、`amountField` 就是格子里的金额、`expandDays` 就是第 1/16 日加高、
// `CompletionToggle` 就是「已支付」勾选。而 `ViewRenderer` 只在
// `view.schedule && kind === 'Calendar'` 时才挂它。
//
// R13 逐层数过：`schedule` / `maxItemsPerDay` / `completion` / `amountField` / `expandDays`
// 在授权 pack、`plan.ts`、`contract.ts` 三层的出现次数**全是 0**。断口不在投影
// （`open-shell.mjs` 的 `projectContract` 对 `schedule` 是整块转发，不是白名单挑键），
// 也不在视图契约类型（`ScheduleContract` 五个键一个不缺），而在**授权期没人写**：
// 全仓库 `schedule:` 只有一个出现点，就是那个转发。没有任何 producer。
//
// 于是一道点名了日历的题掉到 fallback 的 `CalendarView`，7 条 criteria 一起钉死。
//
// 这条测试守的是「日历页必须自带它的时间轴声明」，判据只有结构：
// 视图是 Calendar + 实体有 date 列 → 必须发 `schedule.dateField`；实体另有货币/数值列
// → 必须发 `amountField`。不读字段名，不读中文。
// （`completion` 例外，理由见下面那条测试。）
const ENTITY = {
  name: 'Bill',
  label: '账单日历',
  fields: [
    { name: 'name', label: '名称', type: 'text' },
    { name: 'dueDate', label: '到期日', type: 'date' },
    { name: 'amount', label: '预期金额', type: 'currency' },
    { name: 'paid', label: '已支付', type: 'boolean' },
  ],
};

// `prdViewKind` 把这个实体判成 `Calendar` → `CalendarView`，与产线路径一致：
// 题目那道 `/bills` 也正是这么落到 CalendarView 的。
const REQUEST = [
  '## 核心对象与关系',
  '',
  '### 账单日历 · `Bill`',
  '',
  '| 字段 | 类型 |',
  '| --- | --- |',
  '| 名称 | 文本 |',
  '| 到期日 | 日期 |',
  '| 预期金额 | 金额 |',
  '| 已支付 | 布尔 |',
].join('\n');

const calendarView = () => {
  const { views } = pageSurfaces(REQUEST, [ENTITY], [], {}, 'toc');
  const calendar = views.find(view => view.type === 'CalendarView');
  assert.ok(calendar, '这道请求点名了日历视图，草稿里却没有 CalendarView —— 那这条测试的前提要跟着改');
  return calendar;
};

test('日历视图必须自带 schedule 声明，否则渲染器只能挂 fallback', () => {
  const calendar = calendarView();
  assert.ok(
    calendar.schedule && typeof calendar.schedule === 'object',
    'CalendarView 没有 schedule 块 —— ViewRenderer 的 `view.schedule && kind === "Calendar"` '
    + '永远为假，temporal-calendar-view 到不了，maxItemsPerDay/CompletionToggle/amountField 全部落空',
  );
});

test('schedule 的时间轴是那个 date 列，不是猜出来的名字', () => {
  const { schedule } = calendarView();
  assert.equal(schedule?.dateField, 'dueDate',
    'dateField 必须指向实体唯一的 date 列 —— 这是结构判据，不是字段名白名单');
});

test('实体有货币列，日历格子就该显示金额', () => {
  const { schedule } = calendarView();
  assert.equal(schedule?.amountField, 'amount',
    'amountField 没发出来，格子只画名字 —— 请求要求「含金额」');
});

test('有布尔列也不发 completion —— 那个键在这一层是死的', () => {
  const { schedule } = calendarView();
  // `CompletionToggle` 第 25 行：`setAction`/`clearAction` 一个都没有就 `return null`。
  // 那两个键点名的是领域命令，而草稿期只授权 CRUD 动词，没有命令可点名。
  // 所以发一个 `completion` 只会得到一个「看起来配好了、实际永不渲染」的键 ——
  // 比不发更难发现。这条断言把这个边界钉住：等谁把命令授权了，再由他来发 completion。
  assert.equal(schedule?.completion, undefined,
    '发了一个没有 setAction/clearAction 的 completion —— CompletionToggle 会直接 return null');
});

test('没有 date 列的实体不会被硬塞一个 schedule', () => {
  // 反向守卫：这条判据的输入是结构，所以结构不成立时它必须闭嘴，
  // 否则 `dateField` 会指向一个不存在的列，整页日历静默画空。
  // 标题仍然点名日历（所以视图种类还是 CalendarView），但实体一个 date 列都没有。
  const dateless = {
    name: 'Note',
    label: '备注日历',
    fields: [
      { name: 'name', label: '标题', type: 'text' },
      { name: 'body', label: '正文', type: 'text' },
    ],
  };
  const { views } = pageSurfaces(
    ['## 核心对象与关系', '', '### 备注日历 · `Note`', '',
      '| 字段 | 类型 |', '| --- | --- |', '| 标题 | 文本 |', '| 正文 | 文本 |'].join('\n'),
    [dateless], [], {}, 'toc',
  );
  for (const view of views) {
    assert.ok(!view.schedule,
      '实体没有 date 列却发了 schedule —— dateField 会指向不存在的列，日历静默画空');
  }
});

test('renderer 侧的挂载条件没有变 —— 这条测试的前提就是它', async () => {
  const source = await readFile(new URL('../template-fragment/view-renderer/ViewRenderer.tsx', import.meta.url), 'utf8');
  assert.match(source, /view\.schedule\s*&&\s*kind\s*===\s*'Calendar'\s*\?\s*<TemporalCalendarView/u,
    'ViewRenderer 换了挂载条件 —— 上面几条断言守的键要跟着重新对一遍');
});
