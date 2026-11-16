// 「数量」一族的列默认非负 —— 那张词表在 416 个包上标定过，对不声明任何界的列是对的。
// 但它此前**无条件先返回**，于是一列有符号的流水说不出自己是有符号的：声明
// `min: -1000000` 一个字都不起作用，因为计数规则先答完了。
//
// 代价在同一个产品里就自相矛盾：一份租赁台账的库存流水，种子写进了 -6 / -8 的盘亏行，而同
// 一条记录从产品自己的表单再输一次会被拒 ——「变动数量 不能小于 0」。演示数据是这个产品自己
// 造的，却过不了这个产品自己的校验。
import test from 'node:test';
import assert from 'node:assert/strict';
import { readFile } from 'node:fs/promises';
import path from 'node:path';
import { fileURLToPath } from 'node:url';

const ROOT = path.dirname(path.dirname(fileURLToPath(import.meta.url)));
const source = await readFile(path.join(ROOT,
  '../shared/ProviderAdapters/local-sqlite/server/manus-domain/field-values.ts'), 'utf8');

test('声明的界排在推断的非负之前', () => {
  const min = source.indexOf("const min = boundOf(field, 'min')");
  const inferred = source.indexOf('countsThings(field) && parsed < 0');
  assert.ok(min > 0 && inferred > 0);
  assert.ok(min < inferred, '推断仍然先返回，写出来的 min 就还是一个字都不起作用');
});

test('推断只在没有声明界的时候开口', () => {
  assert.match(source, /if \(min === null && countsThings\(field\) && parsed < 0\)/u);
});

test('词表本身没有被放宽 —— 修的是次序，不是判据', () => {
  // 放宽词表会把一整类真的计数列放开，那是另一个方向的错。
  assert.match(source, /const A_COUNT = \/数量\|件数\|台数/u);
  assert.match(source, /\\b\(\?:stock\|quantity\|qty\|count\|inventory/u);
});

test('声明的 max 仍然照旧', () => {
  assert.match(source, /const max = boundOf\(field, 'max'\)/u);
  assert.match(source, /parsed > max\) return refuse\('field\.aboveMaximum'/u);
});
