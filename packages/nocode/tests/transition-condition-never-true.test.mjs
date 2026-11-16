// 一条写错的 `condition` 不是失效，而是把生命周期的一条边变成死局。跨记录路径尤其危险：
// 作者想写「上游报价必须客户确认」，运行时却只读本行 `record[field]`，所以 `quote.status`
// 不是一跳路径，只是一列名字里带点、而本行并不存在的列。
import assert from 'node:assert/strict';
import test from 'node:test';

import { transitionConditionNeverTrue } from '../scripts/derive-precheck.mjs';

const payloadWith = condition => ({
  entities: [{
    name: 'Order',
    primaryField: 'code',
    fields: [
      { name: 'code', type: 'text' },
      { name: 'quote', type: 'relation', relation: { entity: 'Quote' } },
      {
        name: 'status',
        type: 'status',
        options: ['草稿', '已确认'],
        transitions: [{ from: '草稿', to: '已确认', condition }],
      },
    ],
  }],
});

test('跨记录路径被拦下，并把作者送到真正能表达它的位置', () => {
  const found = transitionConditionNeverTrue(payloadWith({
    field: 'quote.status',
    operator: '==',
    value: '客户已确认',
  }));
  assert.equal(found.length, 1);
  assert.equal(found[0].severity, 'block');
  assert.equal(found[0].code, 'NOCODE_TRANSITION_CONDITION_NEVER_TRUE');
  assert.match(found[0].detail, /带点的路径/u);
  assert.match(found[0].fix, /business-rules\.ts/u);
  assert.match(found[0].fix, /relatedRecord/u);
});

test('运算符、集合值和字段名三种静态死局都拦下', () => {
  const cases = [
    [{ field: 'code', operator: 'lt', value: 10 }, /不在这八个/u],
    [{ field: 'code', operator: 'in', value: 'A' }, /数组/u],
    [{ field: 'missing', operator: '==', value: 'A' }, /不是 Order 的列/u],
    [{ field: '', operator: '==', value: 'A' }, /没有 `field`/u],
  ];
  for (const [condition, reason] of cases) {
    const found = transitionConditionNeverTrue(payloadWith(condition));
    assert.equal(found.length, 1, JSON.stringify(condition));
    assert.match(found[0].detail, reason);
  }
});

test('同一条记录真有的列和八个运算符保持沉默', () => {
  for (const [operator, value] of [
    ['==', 'A'],
    ['!=', 'A'],
    ['in', ['A']],
    ['not_in', ['A']],
    ['<', 10],
    ['<=', 10],
    ['>', 10],
    ['>=', 10],
  ]) {
    assert.deepEqual(
      transitionConditionNeverTrue(payloadWith({ field: 'code', operator, value })),
      [],
      operator,
    );
  }
});

test('没有 condition 和缺失形状时一个字都不说，也不炸', () => {
  for (const payload of [
    undefined,
    null,
    {},
    { entities: [] },
    { entities: 1 },
    { entities: [null, 3, { name: 'Order', fields: 'x' }] },
    { entities: [{ name: 'Order', fields: [] }] },
  ]) {
    assert.deepEqual(transitionConditionNeverTrue(payload), []);
  }
});