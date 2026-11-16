// 一条算式可以拿另一条算式的结果当操作数，而 `formulaValuesFor` 只算一趟：后一条读到的是
// `undefined`，`specValue` 正确地答 `null`，于是那一列不是错的，是**空的** —— 契约里有它、
// 页面上有那一列、每道静态门都绿，格子里画一个「—」。
//
// 实测一份土耳其 CRM：`netTotal = lineTotal - 各项折扣`（操作数是一个 rollup）算出 6160，
// 而 `grossProfit = netTotal - costTotal` 和 `remaining = netTotal - paidTotal` 两条都是
// `null`。两步的算账是最常见的形状之一：小计→税→合计、净额→成本→毛利、应收→已收→未收。
import test from 'node:test';
import assert from 'node:assert/strict';
import { formulaValuesFor } from '../../shared/ProviderAdapters/local-sqlite/server/manus-domain/formula-fields.ts';

const field = (name, formula) => ({ name, formula });

test('算式读得到另一条算式的结果', () => {
  const fields = [
    field('netTotal', 'lineTotal - generalDiscount'),
    field('grossProfit', 'netTotal - costTotal'),
  ];
  const values = formulaValuesFor(fields, { lineTotal: 7360, generalDiscount: 1200, costTotal: 5004 });
  assert.equal(values.netTotal, 6160);
  assert.equal(values.grossProfit, 1156, '第二步从来没有算出来过');
});

test('声明顺序不影响结果 —— 依赖在后面声明也算得出来', () => {
  const fields = [
    field('grossProfit', 'netTotal - costTotal'),
    field('netTotal', 'lineTotal - generalDiscount'),
  ];
  const values = formulaValuesFor(fields, { lineTotal: 7360, generalDiscount: 1200, costTotal: 5004 });
  assert.equal(values.grossProfit, 1156);
});

test('三层也收敛', () => {
  const fields = [
    field('subtotal', 'qty * price'),
    field('withTax', 'subtotal + tax'),
    field('due', 'withTax - paid'),
  ];
  const values = formulaValuesFor(fields, { qty: 3, price: 100, tax: 30, paid: 50 });
  assert.equal(values.subtotal, 300);
  assert.equal(values.withTax, 330);
  assert.equal(values.due, 280);
});

test('互相引用的一对是两个 null，不是一次栈溢出', () => {
  const fields = [field('a', 'b + 1'), field('b', 'a + 1')];
  const values = formulaValuesFor(fields, {});
  assert.equal(values.a, null);
  assert.equal(values.b, null);
});

test('算不出来的算式仍然是键在值为 null —— 不是缺席的键', () => {
  const values = formulaValuesFor([field('x', 'missing * 2')], { other: 1 });
  assert.ok('x' in values);
  assert.equal(values.x, null);
});

test('没有算式的字段一个键都不写', () => {
  assert.deepEqual(formulaValuesFor([{ name: 'plain' }, { name: 'empty', formula: '' }], { plain: 5 }), {});
});
