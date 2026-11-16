// 「删除这条路演练不了」是一条**数据体量**的判据,不是功能判据。
//
// 评审要走一遍删除时问的是「拿这批数据删会看见什么」,而那需要同一张表里两种行都在:一条
// 没人引用的(删得掉),一条挂着下游的(删了看历史还在不在)。少哪一种,对应要求就记成
// unverified —— 而 unverified 直接算 0 分,和功能没做同价。实测原话是「没有可安全删除、且
// 已挂销售的一次性用户」,`frappe-complex-03` 一份 7 项 unverified,D1.12 拿 0。
import test from 'node:test';
import assert from 'node:assert/strict';

import { deletionRehearsalProblems } from '../scripts/fixture-quality.mjs';

const fields = new Map([
  ['Customer', [{ name: 'name', type: 'text' }]],
  ['Sale', [
    { name: 'code', type: 'text' },
    { name: 'customer', type: 'relation', relationEntity: 'Customer' },
  ]],
]);

const plan = (customers, sales) => [
  { entity: 'Customer', identityField: 'name', mode: 'initial-data', records: customers },
  { entity: 'Sale', identityField: 'code', mode: 'initial-data', records: sales },
];

const on = (problems, entity) => problems.filter(problem => problem.entity === entity);

test('两种行都在时不报 —— 一条挂着销售,一条没人引用', () => {
  const problems = deletionRehearsalProblems(plan(
    [{ name: '王芳' }, { name: '赵磊' }],
    [{ code: 'S1', customer: '王芳' }, { code: 'S2', customer: '王芳' }],
  ), fields);
  assert.deepEqual(on(problems, 'Customer'), []);
});

test('每一行都挂着下游时报 —— 一条都删不动,删除路径根本走不到', () => {
  const problems = deletionRehearsalProblems(plan(
    [{ name: '王芳' }, { name: '赵磊' }],
    [{ code: 'S1', customer: '王芳' }, { code: 'S2', customer: '赵磊' }],
  ), fields);
  const [problem] = on(problems, 'Customer');
  assert.ok(problem, '两行全被引用,必须报');
  assert.match(problem.what, /delete path cannot be rehearsed/u);
  assert.match(problem.detail, /no record here is free of downstream references/u);
  assert.match(problem.detail, /2 referenced and 0 free/u);
});

test('一条挂下游的都没有时也报 —— 删了证明不了历史还在', () => {
  const problems = deletionRehearsalProblems(plan(
    [{ name: '王芳' }, { name: '赵磊' }],
    [{ code: 'S1', customer: '' }, { code: 'S2' }],
  ), fields);
  const [problem] = on(problems, 'Customer');
  assert.ok(problem, '一行都没被引用,必须报');
  assert.match(problem.detail, /no record here carries a downstream reference/u);
  assert.match(problem.detail, /0 referenced and 2 free/u);
});

test('没有任何入向关系的表不问 —— 「保不保留历史」在它身上不是个问题', () => {
  const problems = deletionRehearsalProblems([
    { entity: 'Setting', identityField: 'key', mode: 'initial-data', records: [{ key: 'a' }, { key: 'b' }] },
  ], new Map([['Setting', [{ name: 'key', type: 'text' }]]]));
  assert.deepEqual(problems, []);
});

test('导入的行和生成的行一视同仁,但非 initial-data 的分片不看', () => {
  const problems = deletionRehearsalProblems([
    { entity: 'Customer', identityField: 'name', mode: 'reference', records: [{ name: '王芳' }, { name: '赵磊' }] },
    { entity: 'Sale', identityField: 'code', mode: 'initial-data', records: [{ code: 'S1', customer: '王芳' }] },
  ], fields);
  assert.deepEqual(on(problems, 'Customer'), [], 'mode 不是 initial-data 的表不属于这批种子');
});

test('只有一行的表不问 —— 它连「两种行」这个前提都不成立,该报的是行数', () => {
  const problems = deletionRehearsalProblems(plan(
    [{ name: '王芳' }],
    [{ code: 'S1', customer: '王芳' }],
  ), fields);
  assert.deepEqual(on(problems, 'Customer'), []);
});

test('关系列没填的行算「没人引用」,不算引用了空', () => {
  const problems = deletionRehearsalProblems(plan(
    [{ name: '王芳' }, { name: '赵磊' }, { name: '孙悦' }],
    [{ code: 'S1', customer: '王芳' }, { code: 'S2', customer: null }],
  ), fields);
  assert.deepEqual(on(problems, 'Customer'), [], '一条挂着、两条自由,两种行都在');
});
