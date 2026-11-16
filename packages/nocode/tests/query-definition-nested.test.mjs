// `queries[]` 的条目自带 `definition` 时，编译器会再包一层：运行时读 `definition.where` 得到
// `undefined`，这条查询于是**匹配所有行**，声明的 `measures` 一个都不算。
//
// 实测一份租赁台账：首页「待处理请求」印 12（全部），旁边看板同时显示待处理 3 条 —— 两个
// 互相矛盾的数字，scaffold 与 verify 全绿。同一份 payload 里写在顶层的那几条编译得完全正确。
import test from 'node:test';
import assert from 'node:assert/strict';
import { nestedQueryDefinitions } from '../scripts/derive-precheck.mjs';

const flat = { id: 'bekleyen', label: '待处理', source: 'Budget', where: 'status == "pending"' };
const nested = { id: 'bekleyen', label: '待处理', entity: 'Budget',
  definition: { source: 'Budget', where: 'status == "pending"' } };

test('自己包了一层的被拒，并点名多出来的键', () => {
  const found = nestedQueryDefinitions({ queries: [nested] });
  assert.equal(found.length, 1);
  assert.equal(found[0].severity, 'error');
  assert.equal(found[0].code, 'NOCODE_QUERY_DEFINITION_NESTED');
  assert.match(found[0].problems[0], /bekleyen/u);
  assert.match(found[0].problems[0], /where/u);
  assert.match(found[0].fix, /"source": "Budget"/u);
});

test('平的形状不说话', () => {
  assert.deepEqual(nestedQueryDefinitions({ queries: [flat] }), []);
  assert.deepEqual(nestedQueryDefinitions({ queries: [] }), []);
  assert.deepEqual(nestedQueryDefinitions({}), []);
});

test('一份 payload 里两种拼法并排时，只点名错的那条', () => {
  const found = nestedQueryDefinitions({ queries: [flat, nested] });
  assert.equal(found[0].problems.length, 1);
});

test('app:{} 包一层也读得到', () => {
  assert.equal(nestedQueryDefinitions({ app: { queries: [nested] } }).length, 1);
});
