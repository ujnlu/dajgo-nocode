// 看板上的两张图，钉的是「它们凭什么画」而不是像素。
//
// 一份交付的 ToB 控制台首页只有：数字卡、状态胶囊、月历——一张图都没有。验收意见是
// 「很多页面都没有图片、图标或 canvas，看起来很空洞」。这里的两处修法都不造数据：
// 环图画的是契约声明的生命周期在已播记录上的真实分布，柱图那张卡换了个能画的实体。
import assert from 'node:assert/strict';
import test from 'node:test';
import { readFile } from 'node:fs/promises';
import path from 'node:path';

const ROOT = path.join(import.meta.dirname, '..');
const summary = await readFile(path.join(ROOT, 'template-fragment/structures/dashboard-summary.tsx'), 'utf8');
const view = await readFile(path.join(ROOT, 'template-fragment/structures/dashboard-view.tsx'), 'utf8');

test('状态分布环图只在有生命周期、且不止一个状态有记录时才画', () => {
  const body = summary.slice(summary.indexOf('export function LifecycleBreakdown'));
  // 两条沉默条件都在：没有生命周期／只有一个状态占了全部记录。后者是「100% 的某某」，
  // 一个圆环承诺的是比较，画出来就是在承诺一个不存在的比较。
  assert.match(body, /states\.length < 2\) return null/u);
  assert.match(body, /\(slices\.length < 2 \|\| total === 0\)\) return null/u);
  // 数据来自契约声明的状态与实际记录，不是任何一张表。
  assert.match(body, /CONTRACT\.stateMachines\.find/u);
  assert.match(body, /records\.filter\(record => String\(record\[machine!\.field\]/u);
  // 颜色跟胶囊同源：同一个 `--chart-N`，按状态在声明选项里的下标取。
  assert.match(body, /var\(--chart-\$\{\(slice\.index % 5\) \+ 1\}\)/u);
});

test('走势卡挑一个真有时间轴的实体，而不是页面上的第一个', () => {
  // `TrendCard` 自己会对没有日期列的实体返回 null——这是对的，而 `entities[0]` 是 部门 时，
  // 整页就一张图都没有，尽管契约里有四个带日期的实体。
  // `trendSubjectOf` keeps the dated-entity rule and puts a stored money column ahead of it:
  // a roster's derived rollup over its baptism dates is not a trend, a ledger's amounts are.
  assert.match(view, /<TrendCard entity=\{trendSubjectOf\(entities\)\} \/>/u);
  const subject = view.slice(view.indexOf('function trendSubjectOf('));
  assert.match(subject, /entities\.filter\(candidate => scopingFieldOf\(candidate\)\)/u);
  assert.match(subject, /return ledger \?\? dated\[0\] \?\? entities\[0\];/u);
  // 环图上限为二：六个生命周期实体的首页会变成一页圆环。
  assert.match(view, /\.slice\(0, 2\)\.map\(entity => <LifecycleBreakdown/u);
});
