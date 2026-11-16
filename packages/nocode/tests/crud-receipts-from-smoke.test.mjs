// 「提交后创建计划」这种句子被判成 workflow 家族、要 success-persisted;smoke 已经真的建过
// 并跨上下文读回,那张回执现在写到这些行上。语言主张也认得「界面使用土耳其语文案」。
import test from 'node:test';
import assert from 'node:assert/strict';
import { crudProbePlan, runCrudProbes, bankableCrudProbes, deliveryFormClaim } from '../scripts/lib/receipt-prober.mjs';

const ledger = { requirements: [
  { id: 'r1', state: 'needs-ai', family: 'workflow', text: '填写团队、标题、周开始日期，提交后创建计划', reason: 'workflow prose is not backed by an executable action outcome: WeeklyPlan.create' },
  { id: 'r2', state: 'needs-ai', family: 'workflow', text: '点击 Yeni plan olustur 后创建计划并跳转', reason: 'workflow prose is not backed by an executable action outcome: WeeklyPlan.create' },
  { id: 'r3', state: 'needs-ai', family: 'workflow', text: '编辑会话', reason: 'workflow prose is not backed by an executable action outcome: Session.update' },
  { id: 'r4', state: 'proved', family: 'workflow', text: 'x', reason: 'workflow prose is not backed by an executable action outcome: Drill.create' },
] };
const results = [
  { kind: 'mutation', verb: 'create', entity: 'WeeklyPlan', status: 'pass' },
  { kind: 'cross-context-persistence', sourceVerb: 'create', entity: 'WeeklyPlan', status: 'pass' },
  { kind: 'mutation', verb: 'update', entity: 'Session', status: 'skip' },
];

test('判据点名的 <实体>.<动词> 按动词分组,只收 needs-ai', () => {
  assert.deepEqual(crudProbePlan(ledger).map(e => [e.entity, e.verb, e.requirementIds]),
    [['WeeklyPlan', 'create', ['r1', 'r2']], ['Session', 'update', ['r3']]]);
});

test('smoke 真的持久化了那个动词才有回执;跳过的动词一条都不入账', () => {
  const rows = runCrudProbes(crudProbePlan(ledger), results);
  assert.deepEqual(rows.map(r => r.receipts), [['success-persisted'], []]);
  assert.match(rows[1].why, /Session\.update/);
  assert.deepEqual(bankableCrudProbes(rows).map(b => b.requirementId), ['r1', 'r2']);
});

test('「界面使用土耳其语文案」「韩语界面」都是语言主张', () => {
  assert.equal(deliveryFormClaim('界面使用土耳其语文案，包括 Haftalik Plan、Seans'), 'language');
  assert.equal(deliveryFormClaim('采用韩语界面和黑色霓虹绿风格'), 'language');
  assert.equal(deliveryFormClaim('葡萄牙语支持'), 'language');
  assert.equal(deliveryFormClaim('列表支持分页'), null);
});
