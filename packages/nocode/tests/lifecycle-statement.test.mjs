import assert from 'node:assert/strict';
import test from 'node:test';
import {
  approverClaim, denialClauses, lifecycleMatch, resolveEntity, roleStatement, stateChain, stateNamesMatch,
} from '../scripts/lib/lifecycle-statement.mjs';

test('a state chain is read out of its surrounding cell, parentheses and fork', () => {
  assert.deepEqual(stateChain('3｜招聘｜职位管理（草稿→审批→招聘中→暂停→关闭）｜职位与 HC 管理').nodes,
    ['草稿', '审批', '招聘中', '暂停', '关闭']);
  assert.deepEqual(stateChain('**JobOffer**：Draft → Pending Approval → Approved → Released → Accepted / Declined（Workflow 引擎）').nodes,
    ['Draft', 'Pending Approval', 'Approved', 'Released', 'Accepted', 'Declined']);
  assert.equal(stateChain('Gemini → Anthropic'), null, '两段不是链');
  assert.equal(stateChain('src/a.ts → src/b.ts → src/c.ts'), null, '路径不是状态');
});

test('state names tolerate the tense word and the spelling the contract adds', () => {
  assert.ok(stateNamesMatch('审批', '审批中'));
  assert.ok(stateNamesMatch('关闭', '已关闭'));
  assert.ok(stateNamesMatch('Pending Approval', 'pending_approval'));
  assert.ok(!stateNamesMatch('已批准', '已拒绝'));
  assert.ok(!stateNamesMatch('中', '审批中'), '单字不算');
});

const entity = {
  name: 'JobOffer', label: 'Offer',
  fields: [{ name: 'status', type: 'status',
    options: ['草稿', '审批中', '已批准', '已发放', '已接受', '已拒绝'].map(value => ({ value })),
    transitions: [{ from: '草稿', to: '审批中' }, { from: '审批中', to: '已批准' }, { from: '已批准', to: '已发放' },
      { from: '已发放', to: '已接受' }, { from: '已发放', to: '已拒绝' }] }],
};

test('a chain matches a lifecycle by names, or by size only when the sentence named the entity', () => {
  const zh = lifecycleMatch(['草稿', '审批', '已批准', '已发放', '接受', '拒绝'], entity);
  assert.equal(zh.by, 'names');
  assert.equal(zh.matched, 6);
  const en = ['Draft', 'Pending Approval', 'Approved', 'Released', 'Accepted', 'Declined'];
  assert.equal(lifecycleMatch(en, entity), null, '没点名的实体不按规模认');
  assert.equal(lifecycleMatch(en, entity, { named: true }).by, 'size');
  assert.equal(lifecycleMatch(['待处理', '进行中', '已完成'], entity), null);
});

const roles = new Map([
  ['hr-manager', { label: 'HR经理' }], ['hr-user', { label: 'HR专员' }],
  ['interviewer', { label: '面试官' }], ['employee', { label: '员工自助' }],
]);

test('a role row names a declared role by id, label or bracketed alias', () => {
  assert.equal(roleStatement('HR User（HR 专员）｜职位/候选人/投递；不可审批 Offer', roles).roleId, 'hr-user');
  assert.equal(roleStatement('| HR Manager | 全部 HR 数据读写 |', roles).roleId, 'hr-manager');
  assert.equal(roleStatement('面试官：仅可读被分配的面试', roles).roleId, 'interviewer');
  assert.equal(roleStatement('Employee Self Service｜仅本人请假单的创建与查看', roles).roleId, 'employee');
  assert.equal(roleStatement('候选人投递后 HR 专员收到提醒', roles), null, '角色在句中而不是句首');
  assert.equal(roleStatement('HR Manager', roles), null, '只有头没有身');
});

test('denial clauses carry the verb, the object, and the two narrowing shapes', () => {
  assert.deepEqual(denialClauses('职位/候选人/投递/面试/Offer 创建编辑；不可审批 Offer').map(row => [row.verb, row.object]),
    [['approve', 'Offer']]);
  assert.deepEqual(denialClauses('仅可读被分配的面试与关联投递；可提交面试评价').map(row => [row.verb, row.object]),
    [['read-only', '面试']]);
  assert.deepEqual(denialClauses('仅本人请假单的创建与查看').map(row => [row.verb, row.object]),
    [['own-only', '请假单']]);
  assert.deepEqual(denialClauses('全部 HR 数据读写；Offer / 职位 / 请假审批'), []);
});

test('an object resolves to one entity, and a document beats a dictionary on a tie', () => {
  const entities = new Map([
    ['LeaveRequest', { name: 'LeaveRequest', label: '请假申请' }],
    ['LeaveType', { name: 'LeaveType', label: '请假类型' }],
    ['JobOffer', { name: 'JobOffer', label: 'Offer' }],
    ['Interview', { name: 'Interview', label: '面试安排' }],
  ]);
  assert.equal(resolveEntity('请假单', entities)?.name, 'LeaveRequest');
  assert.equal(resolveEntity('Offer', entities)?.name, 'JobOffer');
  assert.equal(resolveEntity('面试', entities)?.name, 'Interview');
  assert.equal(resolveEntity('报销单', entities), null);
});

test('an approver claim reads the names after 审批角色, never the chain itself', () => {
  const claim = approverClaim('Draft → Pending → Approved（Workflow 引擎，审批角色 HR Manager / 直线经理）', roles);
  assert.deepEqual(claim.matched, ['hr-manager']);
  assert.deepEqual(claim.unmatched, ['直线经理']);
  assert.equal(approverClaim('草稿→审批→招聘中→暂停→关闭', roles), null);
});
