import test from 'node:test';
import assert from 'node:assert/strict';
import { readFile } from 'node:fs/promises';

const structure = name => readFile(new URL(`../template-fragment/structures/${name}`, import.meta.url), 'utf8');

test('calendar and timeline agenda rows expose stable record identity', async () => {
  const source = await structure('record-agenda.tsx');
  // 身份标在行上,但 `data-record-id` 只在上面那层时间面画不出记录时才补。那个属性平时
  // 由时间面负责:日历的日格片在 `temporal-calendar-view.tsx` 上打 `data-record-id`,
  // `GanttChart` 打在每根条所在的 `<li>` 上。这里再无条件打一次就是两个元素认领同一条
  // 记录,浏览器 QA 数出来的渲染条数会翻倍,而建单流程的检查正是拿这个数做比对。
  //
  // 例外是窄屏:`temporal-calendar.css` 在 767px 以下把 `.temporal-entry` 整个
  // `display:none`(45px 宽的日格放不下名字),于是那一屏一条可见记录都没有,判据记成
  // 「surface renders no records」。`markIds` 就是这一半 —— 任何一个宽度上都恰好有一个
  // 元素认领这条记录。所以这里钉的是「条件化」,不是「不存在」。
  //
  // 行的稳定身份另走两条不与之冲突的路:`key` 用 `record.id` 让 React 认行,行内的控件用
  // `data-record-action-for` 说明自己操作的是哪条记录。
  assert.match(source, /<li\s+key=\{record\.id\}[\s\S]{0,200}?className="flex flex-wrap/u);
  assert.match(source, /markIds\s*\?\s*\{ 'data-record-id': record\.id \}\s*:\s*\{\}/u);
  assert.match(source, /data-record-action-for=\{record\.id\}/u);
});

test('chart loading exposes machine and assistive readiness state', async () => {
  const source = await structure('chart-view.tsx');
  assert.match(source, /aria-busy=\{isPending \|\| undefined\}/u);
  assert.match(source, /role="status" className="sr-only">\{COPY\.loading\}/u);
});
