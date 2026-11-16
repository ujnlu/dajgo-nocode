import assert from 'node:assert/strict';
import test from 'node:test';
import { readFile } from 'node:fs/promises';

// U10：Calendar 的 structure adapter 不 emit `data-record-id`。
//
// 实测证据：3 个视口下，一张 Calendar 页面上数到 50 个字段标记、**0** 个记录标记。
// 抓取器靠 `data-record-id` 数「这一页上有几条记录」，所以一页画满了记录的月历
// 在它眼里是空的。
//
// 同族里另外两个已经在做了 —— `record-table.tsx` 挂在 `<TableRow>` 上，
// `record-cards.tsx` 挂在卡片外层 `<div>` 上。这不是要发明一个新机制，
// 是同一族里漏了一个。照它们的写法补。
const root = new URL('../', import.meta.url);
const AT = 'template-fragment/structures/';

// 注释先剥掉。这条测试断言的是「某个属性出现在源码里」，而本文件上面这段解释里
// 就写着 `data-record-id` 这个词 —— 不剥注释的话，把实现删掉断言照样绿。
const stripComments = source => source
  .replace(/\/\*[\s\S]*?\*\//gu, ' ')
  .replace(/^\s*\/\/.*$/gmu, ' ');
const read = async file => stripComments(await readFile(new URL(AT + file, root), 'utf8'));

// 同族三个成员：两个已经在做的对照组，和漏掉的那个。
const FAMILY = ['record-table.tsx', 'record-cards.tsx', 'entity-view-adapters.tsx'];

test('记录标记是同族的共同规则，不是两个成员的私有习惯', async () => {
  for (const file of ['record-table.tsx', 'record-cards.tsx']) {
    const source = await read(file);
    assert.match(source, /data-record-id=\{/u,
      `${file} 不再 emit data-record-id 了？那这条测试的对照组要跟着改`);
  }
});

test('Calendar 的每条记录 emit 与记录数相等的 data-record-id', async () => {
  const source = await read('entity-view-adapters.tsx');
  // `CalendarView` 那一段：从它的函数头切到下一个顶层 export，避免把别的 View
  // 已经挂好的标记算到它头上。
  const start = source.indexOf('export function CalendarView');
  assert.ok(start >= 0, 'entity-view-adapters.tsx 里找不到 CalendarView');
  const rest = source.slice(start + 1);
  const next = rest.indexOf('\nexport function ');
  const calendar = next > 0 ? rest.slice(0, next) : rest;

  // 月格上的那一条 —— 每条记录一个 chip，chip 必须自报它是哪条记录。
  // `renderRecord` 是 `ScheduleCalendar` 给每条记录调一次的那个 hook，
  // 所以挂在它渲染出来的元素上，记录标记数就自然等于记录数。
  const renderRecord = calendar.indexOf('renderRecord');
  assert.ok(renderRecord >= 0, 'CalendarView 不再用 renderRecord 画记录了？');

  assert.match(calendar, /data-record-id=\{/u,
    'CalendarView 一个 data-record-id 都没有 emit —— 抓取器数到 0 个记录标记，'
    + '一页画满记录的月历在它眼里是空的');

  // 而且必须在 `renderRecord` 里面挂 —— 挂在月格外面某个容器上只会得到 1 个标记，
  // 不是「与记录数相等」。取 `renderRecord` 之后的那一段来判定。
  const perRecord = calendar.slice(renderRecord);
  assert.match(perRecord, /data-record-id=\{/u,
    'data-record-id 不在 renderRecord 的每条记录上 —— 那样只会 emit 一个标记，'
    + '而不是与记录数相等');
});

test('记录标记读的是记录自己的 id，不是别的什么', async () => {
  const source = await read('entity-view-adapters.tsx');
  const start = source.indexOf('export function CalendarView');
  const rest = source.slice(start + 1);
  const next = rest.indexOf('\nexport function ');
  const calendar = next > 0 ? rest.slice(0, next) : rest;
  const marker = calendar.match(/data-record-id=\{([^}]*)\}/u);
  assert.ok(marker, 'CalendarView 没有 data-record-id');
  assert.match(marker[1], /\.id\b/u,
    `data-record-id 挂的不是记录的 id（读到的是 ${marker[1]}）`);
});
