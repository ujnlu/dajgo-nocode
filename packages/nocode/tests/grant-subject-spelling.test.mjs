// 运行时读得懂的写法，判据必须也读得懂 —— 否则作者被劝退到更弱的那一条。
import test from 'node:test';
import assert from 'node:assert/strict';
import { grantIsEvaluable, unevaluableGrants } from '../scripts/row-scope.mjs';

test('runtime 支持的四种右值全部算可求值', () => {
  assert.equal(grantIsEvaluable('record.assignee == user.subjectId'), true);
  assert.equal(grantIsEvaluable('record.branch == user.tenantId'), true);
  assert.equal(grantIsEvaluable('record.ownerId == user.id'), true);
  assert.equal(grantIsEvaluable('record.status == "مغلق"'), true);
});

test('`&&` 与 `||` 的组合按 runtime 的分法拆', () => {
  assert.equal(grantIsEvaluable('record.a == user.subjectId && record.b == "x"'), true);
  assert.equal(grantIsEvaluable('record.a == user.subjectId || record.b == user.id'), true);
  assert.equal(grantIsEvaluable('record.a == user.subjectId && record.b'), false);
});

test('读不懂的写法照旧被报出来', () => {
  assert.equal(grantIsEvaluable('own'), false);
  assert.equal(grantIsEvaluable('record.client = user.subjectId'), false);   // 单等号
  const found = unevaluableGrants({ roles: { roles: {
    reporter: { entities: { Incident: { read: 'own' } } },
    assignee: { entities: { Incident: { read: 'record.assignee == user.subjectId' } } },
  } } });
  assert.deepEqual(found.map(row => row.role), ['reporter']);
});
