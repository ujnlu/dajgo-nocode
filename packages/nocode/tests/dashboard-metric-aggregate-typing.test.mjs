import assert from 'node:assert/strict';
import test from 'node:test';
import { readFileSync } from 'node:fs';

// `client/src/contract.ts` 是 `as const`，所以 `metric.aggregate` 的类型是**这一个产品**恰好
// 写过的字面量的并集。一份只写了 count 和 sum 的仪表盘把它窄化成 `'count' | 'sum'`，而这条
// 口径链要认全五个词，于是 `=== 'min'` 被编译器判成「两个类型没有重叠」（TS2367），typecheck
// 失败、build 停住 —— 一份完全合法的载荷把整条发布路挡死，而页面本身没有任何问题。
// 实测：六张 count/sum 卡的产品，`nocode verify` 直接 blocked。
const source = readFileSync(
  new URL('../template-fragment/structures/dashboard-summary.tsx', import.meta.url), 'utf8',
);
const tile = source.slice(source.indexOf('function MetricTile('), source.indexOf('export function MetricTiles('));

test('MetricTile compares a widened aggregate, never the narrowed contract literal', () => {
  assert.match(tile, /const aggregate: string = metric\.aggregate \?\? ''/u);
  assert.equal(
    (tile.match(/metric\.aggregate ===/gu) ?? []).length, 0,
    'a comparison against the contract literal reintroduces TS2367 on any product that omits that aggregate',
  );
  // 仍然认得全部五个口径 —— 修的是类型，不是行为。
  for (const word of ['count', 'average', 'min', 'max']) {
    assert.ok(tile.includes(`aggregate === '${word}'`), `${word} is no longer distinguished`);
  }
});
