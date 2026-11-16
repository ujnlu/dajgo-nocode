// 日历的月份控件必须真的驱动下面那张记录列表。
//
// ## 这条测试钉住的缺陷
//
// `CalendarView` 画的是一个 react-day-picker 的月历,上下月导航它自带。但下面那张记录列表
// 过去是 `records.map(...)` —— **全量平铺**,和日历显示哪个月毫无关系;而 `selected` 死钉在
// `datedRecords[0]?.date`,翻月不改它,点某一天也不改列表。控件动了,页面什么都没变。
//
// 一次外部评审把它记成「日历周切换无响应且记录不可交互」,扣进「交互与可用性」那一栏。
// 语料标定:417 个包里 75 个声明 CalendarView(18%),所以这不是某一个产品的口味。
//
// 顺带标定掉的另一半:那 75 个里只有 5 个(1.2%)的实体带 `datetime` 列。所以**没有**做
// 小时轴/周视图 —— 1.2% 和已被语料否掉的叠加合成器(1.1%)是同一个量级。
//
// ## 这条测试能查到什么、查不到什么
//
// 仓库里没有 TypeScript 运行时,`.tsx` 从 node 里 import 不进来,所以这里读的是**源码**。
// 它查得到「机制在不在」——状态绑上去了没有、列表是不是从筛过的集合来的;查不到「筛得对
// 不对」。后者要真产物,归 smoke 与浏览器审计。所以下面每一条都钉在**会变的那处写法**上,
// 尤其是第一条:它断言那个被修掉的死钉写法不再出现。
import test from 'node:test';
import assert from 'node:assert/strict';
import { readFile } from 'node:fs/promises';

import { sharedFile } from './paths.mjs';

const source = async () => readFile(
  await sharedFile('BusinessComponents', 'core', 'CalendarView', 'index.tsx'), 'utf8');

test('选中日不再死钉在第一条记录上', async () => {
  const text = await source();
  assert.doesNotMatch(text, /selected=\{datedRecords\[0\]\?\.date\}/u,
    '这正是那个缺陷本身：选中态是常量，翻月和点日期都改不动它');
  assert.match(text, /selected=\{selectedDay\}/u, '选中态要来自状态');
});

test('月份是状态，并且翻月会清掉当前的日筛选', async () => {
  const text = await source();
  assert.match(text, /useState<Date \| undefined>\(undefined\)/u, '月份与选中日都要是状态');
  assert.match(text, /onMonthChange=\{/u, '翻月要被接住，否则 anchor 永远是第一条记录那个月');
  // 翻到别的月还留着上个月的某一天，列表会是空的，而读者看不出为什么。
  assert.match(text, /onMonthChange=\{\(next\) => \{\s*setMonth\(next\);\s*setSelectedDay\(undefined\);/u,
    '翻月必须清掉日筛选');
});

test('列表从筛过的集合来，不是从全量记录来', async () => {
  const text = await source();
  assert.doesNotMatch(text, /const items = records\.map\(/u,
    '全量平铺就是「控件动了页面没变」的那一半');
  assert.match(text, /const items = visibleRecords\.map\(/u);
  assert.match(text, /const visibleRecords = records\.filter\(/u);
});

test('没有日期的记录不会被月份藏掉', async () => {
  // 它们放不进任何一个格子，被月份筛掉就等于在这个面上彻底消失，而那不是「这个月没有」，
  // 是「这条记录没了」。
  const text = await source();
  assert.match(text, /const date = datedById\.get\(record\.id\);\s*\n\s*if \(!date\) return true;/u,
    '无日期的记录要恒为可见');
});

test('取消筛选的控件是缺席而不是禁用', async () => {
  // 一个 disabled 控件会让 Playwright 等不到可交互，5 秒超时，整页审计作废。
  const text = await source();
  assert.match(text, /\{selectedDay \? \(/u, '没在筛的时候它不该在场');
  assert.doesNotMatch(text, /data-action="clear-day"[\s\S]{0,200}\bdisabled\b/u,
    '不许用 disabled 表达「现在没得清」');
});

test('有记录的日子被标出来 —— 否则翻月这个动作答不出任何问题', async () => {
  const text = await source();
  assert.match(text, /modifiers=\{\{ hasRecords:/u);
  assert.match(text, /modifiersClassNames=\{\{ hasRecords:/u);
});
