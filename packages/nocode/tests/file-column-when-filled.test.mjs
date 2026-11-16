// 一个附件库里没人上传过东西，于是每张卡片印一个「收据文件」标签，右边什么都没有。
//
// `document` 是 `Receipt` 声明的 `file` 字段，`fixtures --apply` 从不播种 file——它是给人上传
// 用的。`surface-projection` 存在的理由正是「没有记录填得上的列就别画」，但它够不着这一列：
// 它裁的是 View **声明**的投影，而这一列有两个来源都不在投影里——`files` 布局自加的下载格，
// 以及声明投影去掉标题和照片后为空、由 `summaryFieldsFor` 兜底挑出来的摘要行。收据库声明的
// `columns` 只有 `title`（正是标题），于是兜底只剩 `document` 可挑。`judge` 在三个视口各判
// 一次 `blankColumn: document (0/5)`，是整个产品里唯一的 major。
//
// 按机制钉：让它消失的是「没有一行填了这个字段就不往下传」，而不是别处某个 CSS 或空态；
// 而且两个来源必须由**同一个**判据管——先只堵了下载格那一次，judge 复测仍然报 0/3。
import test from 'node:test';
import assert from 'node:assert/strict';
import { readFile } from 'node:fs/promises';
import path from 'node:path';
import { fileURLToPath } from 'node:url';

const ROOT = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..');
const fragment = name => readFile(path.join(ROOT, 'template-fragment/structures', name), 'utf8');

test('没有任何一行填过的字段，不会被画成一列空格子', async () => {
  const source = await fragment('entity-list-view.tsx');

  const gate = source.indexOf('const unfilledFieldNames =');
  assert.ok(gate > 0, 'nothing asks which fields the loaded rows actually fill');
  const body = source.slice(gate, gate + 420);

  // 判据读的是**行**。这是这条修复的全部：字段列表答不出「有没有人填过」。
  assert.match(body, /fetched\.some\(/u,
    '判据必须读记录；读 `records` 会随客户端状态筛选而变，摘要行会跟着闪');
  assert.match(body, /typeof value !== 'string' \|\| value\.trim\(\) !== ''/u,
    '空字符串和缺值是同一件事；而 0 和 false 是值，不能一起丢掉');

  // 请求还在路上时什么都不丢：没有行不等于行里没东西。
  assert.match(body, /isPending\s*\n?\s*\?\s*\[\]/u,
    'the gate must drop nothing while the rows are still in flight');

  // 判据必须在 `fetched` 之后算——放进 206 行那批字段推导里，它读到的是空数组。
  const fetched = source.indexOf('const fetched: readonly DomainRecord[]');
  assert.ok(fetched > 0 && gate > fetched, 'the gate must be computed after the rows it reads');

  // 两个来源都归它管。任缺一个，另一个照样把空列画上去。
  const fileField = /const fileField = ([\s\S]*?);\n/u.exec(source.slice(gate))?.[1] ?? '';
  assert.match(fileField, /!unfilledFieldNames\.includes\(fileFieldCandidate\.name\)/u,
    'the files layout download cell must consult the gate');
  const summary = source.slice(source.indexOf('summaryFieldsFor(fields, {'));
  assert.match(summary.slice(0, 200), /exclude: \[\.\.\.cardExcluded, \.\.\.unfilledFieldNames\]/u,
    'the fallback summary ranking must consult the same gate');

  // 传下去的是被判过的那个，不是候选。这一条挡的是「改对了却接错线」。
  assert.match(source, /fileField=\{fileField\}/u);
  assert.doesNotMatch(source, /fileField=\{fileFieldCandidate\}/u,
    'the card must receive the gated field, not the candidate');
});

test('卡片那一侧靠字段缺席来去掉整列，所以上面那道判据才管用', async () => {
  const source = await fragment('record-cards.tsx');
  const row = source.slice(source.indexOf('function FileRow'));
  assert.ok(row.length > 0, 'FileRow is gone from record-cards.tsx');
  const cell = row.indexOf('{fileField && (');
  assert.ok(cell > 0,
    '这一格必须整体挂在 fileField 上：只要还给它一个字段，它就会逐行画出来，'
    + '有值画链接、没值画破折号——这是 0/5 那一列的一半来源');
  assert.match(row.slice(cell, cell + 200), /data-field-name=\{fileField\.name\}/u,
    'the cell is what carries the column name the judge probe counts');

  // 另一半：摘要行也挂 `data-field-name`，所以它也是一列，也要被同一道判据管。
  assert.match(source, /<dt data-field-name=\{field\.name\}/u,
    'a summary row is a column to the probe, which is why the gate covers the ranking too');
});
