// 跨作用域的对照组在不在 —— 又一条**数据体量**判据。
//
// 一条按角色收窄的可见性规则,光有「两个租户」证明不了它对。要判断收窄得准不准,评审需要在
// 同一张表里同时看到两种越界:同一个人在另一间门店的行(作用域拦不拦得住本人),和同一间
// 门店里别人的行(所有者拦不拦得住同店)。少任何一种,这条规则只能记成 unverified,而
// unverified 直接算 0 分。实测原话:「demo 数据里没有『本人跨门店销售 + 同门店他人销售』
// 这一对」,`frappe-complex-03` 的 D1.17 拿 0。
import test from 'node:test';
import assert from 'node:assert/strict';

import { scopeContrastProblems } from '../scripts/fixture-quality.mjs';

const fields = new Map([['Sale', [
  { name: 'code', type: 'text' },
  { name: 'tenant', type: 'text' },
  { name: 'salesperson', type: 'text' },
]]]);

const sales = records => [
  { entity: 'Sale', identityField: 'code', mode: 'initial-data', records },
];
const row = (code, tenant, salesperson) => ({ code, tenant, salesperson });

test('两种越界都在时不报 —— (甲,A) (甲,B) (乙,A)', () => {
  const problems = scopeContrastProblems(sales([
    row('S1', 'T-1042', '甲'),
    row('S2', 'T-2075', '甲'),
    row('S3', 'T-1042', '乙'),
  ]), fields);
  assert.deepEqual(problems, []);
});

test('1:1 配对是这条判据要抓的那种 —— 每列都有两个值,却一个对照都没有', () => {
  // `TENANTS[index % 2]` 配上一人一店时正好长这样:按「有几个租户」抽查看着是齐的。
  const problems = scopeContrastProblems(sales([
    row('S1', 'T-1042', '甲'),
    row('S2', 'T-2075', '乙'),
    row('S3', 'T-1042', '甲'),
  ]), fields);
  const [problem] = problems;
  assert.ok(problem, '两列各有两个值但没有交叉,必须报');
  assert.match(problem.what, /scoped-visibility rule cannot be rehearsed/u);
  assert.match(problem.detail, /one tenant holding rows of two different salesperson values/u);
});

test('只缺「本人跨店」时,报的就只是这一种', () => {
  const problems = scopeContrastProblems(sales([
    row('S1', 'T-1042', '甲'),
    row('S2', 'T-1042', '乙'),
    row('S3', 'T-2075', '丙'),
  ]), fields);
  const [problem] = problems;
  assert.ok(problem);
  assert.match(problem.detail, /one salesperson appearing under two different tenant values/u);
  assert.doesNotMatch(problem.detail, /holding rows of two different/u, '同店他人是齐的,不该一起报');
});

test('某一列只有一个值时不报 —— 缺的是「值不够」,别处在问', () => {
  const problems = scopeContrastProblems(sales([
    row('S1', 'T-1042', '甲'),
    row('S2', 'T-1042', '乙'),
    row('S3', 'T-1042', '丙'),
  ]), fields);
  assert.deepEqual(problems, []);
});

test('没有所有者列的表不问 —— 只有一个维度,谈不上交叉', () => {
  const problems = scopeContrastProblems(sales([
    row('S1', 'T-1042', '甲'),
    row('S2', 'T-2075', '乙'),
    row('S3', 'T-1042', '甲'),
  ]), new Map([['Sale', [{ name: 'code', type: 'text' }, { name: 'tenant', type: 'text' }]]]));
  assert.deepEqual(problems, []);
});

test('作用域列和所有者列撞成同一列时不问', () => {
  // `owner` 同时命中两个词表:那这条判据会退化成「有没有两个值」。
  const problems = scopeContrastProblems([
    { entity: 'Doc', identityField: 'code', mode: 'initial-data', records: [
      { code: 'D1', owner: '甲' }, { code: 'D2', owner: '乙' }, { code: 'D3', owner: '甲' },
    ] },
  ], new Map([['Doc', [{ name: 'code', type: 'text' }, { name: 'owner', type: 'text' }]]]));
  assert.deepEqual(problems, []);
});

test('两列空着的行不参与配对,不算作一个组合', () => {
  const problems = scopeContrastProblems(sales([
    row('S1', 'T-1042', '甲'),
    row('S2', 'T-2075', '甲'),
    row('S3', 'T-1042', ''),
    row('S4', 'T-1042', '乙'),
  ]), fields);
  assert.deepEqual(problems, [], '不数空行,剩下三行两种越界都在');
});

test('不足三行不问 —— 两种越界至少要三行才装得下', () => {
  const problems = scopeContrastProblems(sales([
    row('S1', 'T-1042', '甲'),
    row('S2', 'T-2075', '乙'),
  ]), fields);
  assert.deepEqual(problems, []);
});
