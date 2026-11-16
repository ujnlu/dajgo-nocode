// 一个渲染器支持、文档没写的键，等于一个没人声明的键。
//
// `pageSize` 在 `EntityListView` 里一直被读，`payload-help` 从来没提过它，于是量到的结果是
// 417 个出厂 pack、4970 个视图里 **0 个**声明过它 —— 而分页条的渲染条件写的是
// `view.pageSize && pages > 1`，所以这个技能建出来的每一份产品，每一张列表都把全部记录
// 一次painted完。一份逐字要求「为库存模块及其他模块（如客户端、采购等）添加分页功能」的
// 请求因此在两条评分项上各拿 0 分。
//
// 这条测试钉两件事：有默认值，且分页条不再以「声明过 pageSize」为前提。
import assert from 'node:assert/strict';
import test from 'node:test';
import { readFile } from 'node:fs/promises';

import { pathToFileURL } from 'node:url';
import { paginateRecords } from '../template-fragment/structures/record-pagination.ts';
import { forgeFile } from './paths.mjs';

const LIST = new URL('../template-fragment/structures/entity-list-view.tsx', import.meta.url);

test('the records list paginates without the View declaring a page size', async () => {
  const source = await readFile(LIST, 'utf8');
  assert.match(source, /const PAGE_SIZE = \d+;/u, '得有一个默认页大小');
  assert.match(source, /view\.pageSize \?\? PAGE_SIZE/u, '未声明时要落到默认值');
  assert.doesNotMatch(source, /\{view\.pageSize && pagination\.pages > 1/u,
    '分页条不能以「声明过 pageSize」为前提 —— 没人声明过');
  assert.match(source, /\{pagination\.pages > 1 \? <nav/u, '只由页数决定画不画');
});

// 短于一页的列表不该画分页条，这是「列表装得下」的正确渲染，别把默认值改成噪音。
test('a list shorter than one page still draws no pager', () => {
  const size = 20;
  const short = paginateRecords(Array.from({ length: 6 }, (_, i) => i), 0, size);
  assert.equal(short.pages, 1, '6 条记录只有一页');
  const long = paginateRecords(Array.from({ length: 46 }, (_, i) => i), 0, size);
  assert.equal(long.pages, 3);
  assert.equal(long.rows.length, size);
  assert.equal(paginateRecords(Array.from({ length: 46 }, (_, i) => i), 2, size).rows.length, 6);
});

// 文档这一半：键被读了却没被写下来，是这条缺陷的根因，不是它的注脚。
test('`pageSize` is documented where an author would look for it', async () => {
  // 装好之后 forge 不在这个相对位置上，`paths.mjs` 才知道它在哪。
  const { payloadHelp } = await import(pathToFileURL(await forgeFile('scripts', 'payload-help.mjs')));
  const help = JSON.stringify(payloadHelp('derive'));
  assert.match(help, /pageSize/u, '`derive` 的载荷说明里得有它');
  assert.match(help, /defaults to 20/u, '默认值要说出来，否则作者不知道不写会发生什么');
});
