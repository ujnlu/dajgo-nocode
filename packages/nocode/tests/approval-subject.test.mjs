import assert from 'node:assert/strict';
import test from 'node:test';
import { sharedFile, allPacks } from './paths.mjs';

// 审批闸门此前只问一句「你的角色在审批人名单里吗」。名单说的是**哪个岗位**可以批，
// 说不了**哪个人**该批，也说不了「提交人不能批自己」。
//
// ERPNext 两句都说：`leave_approver` / `expense_approver` 是记录上的用户字段，
// 且默认不允许自审批。这两条都不是 HR 专有的。
const { approvalPolicyFor, approvalSubjectRefusal, approvalRefusal } = await import(
  await sharedFile('ProviderAdapters/local-sqlite/server/manus-domain/approval-policy.ts'));

const policy = extra => ({
  id: 'approval.leave', approverRoles: ['manager'], requiredApprovals: 1,
  stateField: 'status', approvedState: '已批准', ...extra,
});

test('记录点名的审批人之外的人被拒', () => {
  const refusal = approvalSubjectRefusal(
    policy({ approverField: 'approver' }), 'LeaveRequest',
    { actorId: 'u-2', isNamedApprover: false }, false);
  assert.equal(refusal?.code, 'FORBIDDEN');
  assert.match(refusal.message, /different approver/u);
});

test('就是被点名的那个人，放行', () => {
  assert.equal(approvalSubjectRefusal(
    policy({ approverField: 'approver' }), 'LeaveRequest',
    { actorId: 'u-1', isNamedApprover: true }, false), null);
});

// 「答不上来」必须放行，不能当成「不是你」。
//
// 这条是交付回来的那个缺陷：`approverField` 是关系字段，存的是**目标记录**的身份
// （EMP-0001 或一个 uuid），而操作人是 `persona-hr_manager`——两者永远不相等，于是产品里
// 每一次审批都答「操作失败：assigned to a different approver」，包括那些确实由本人审批的。
// 判据一旦对「看不懂的记录」失败关闭，它就会在整个演示上失败关闭。
test('答不上来的时候不拦（未派单 / 关系解析不出人）', () => {
  for (const subject of [
    { actorId: 'u-2' },
    { actorId: 'u-2', isNamedApprover: undefined },
  ]) {
    assert.equal(approvalSubjectRefusal(
      policy({ approverField: 'approver' }), 'LeaveRequest', subject, false), null);
  }
});

test('默认不许提交人批自己', () => {
  const refusal = approvalSubjectRefusal(
    policy(), 'LeaveRequest', { actorId: 'u-1', ownerId: 'u-1' }, false);
  assert.equal(refusal?.code, 'FORBIDDEN');
  assert.match(refusal.message, /filed it/u);
});

test('allowSelfApproval: true 时放行', () => {
  assert.equal(approvalSubjectRefusal(
    policy({ allowSelfApproval: true }), 'LeaveRequest',
    { actorId: 'u-1', ownerId: 'u-1' }, false), null);
});

// 没有归属的行不受影响。演示数据里两种都有：`demo-seed` 给大多数行盖
// `system-initial-data`，另有一部分盖 `persona-<role>` —— 后者会正常触发这条规则，实测
// 过：同一个 hr_manager，批员工提交的 LR-0001 通过，批自己提交的 LR-0017 被拒。
test('无归属的记录不受影响', () => {
  assert.equal(approvalSubjectRefusal(
    policy(), 'LeaveRequest', { actorId: 'u-1' }, false), null);
});

// `access: '*'` 在角色那一层是被豁免的（那是实测过的决定），但自审批不是角色宽窄问题：
// 管理员批自己的申请正是这条规则要管的情形，不是它的边角。
test('unrestricted 角色也不能自审批，但可以越过被点名的审批人', () => {
  assert.equal(approvalSubjectRefusal(
    policy(), 'LeaveRequest', { actorId: 'u-1', ownerId: 'u-1' }, true)?.code, 'FORBIDDEN');
  assert.equal(approvalSubjectRefusal(
    policy({ approverField: 'approver' }), 'LeaveRequest',
    { actorId: 'u-9', isNamedApprover: false }, true), null);
});

test('两个新键从 effect 里读得出来', () => {
  const plan = { policies: [{
    kind: 'rule', id: 'approval.leave',
    definition: {
      type: 'approval', entity: 'LeaveRequest',
      effect: {
        approverRoles: ['manager'], requiredApprovals: 1, stateField: 'status',
        approvedState: '已批准', approverField: 'approver', allowSelfApproval: true,
      },
    },
  }] };
  const resolved = approvalPolicyFor(plan, 'LeaveRequest');
  assert.equal(resolved.approverField, 'approver');
  assert.equal(resolved.allowSelfApproval, true);
});

// 不带 subject 的老调用点行为不变。
test('不传 subject 时判据与从前一致', () => {
  assert.equal(approvalRefusal(policy(), 'LeaveRequest', 'manager', false, '待审', false), null);
  assert.equal(approvalRefusal(policy(), 'LeaveRequest', 'clerk', false, '待审', false)?.code,
    'FORBIDDEN');
});

// 这个默认值的理由本身钉在语料上：382 条审批规则里 379 条的审批人角色同时握着同一实体的
// `create`，也就是说不改的话，「审批」在几乎每个产品里都是同一个人按自己的按钮。
test('语料标定：387 条审批规则里 384 条的审批人角色同时能建单', async () => {
  const packs = await allPacks();
  let rules = 0; let selfApprovable = 0;
  for (const pack of packs) {
    for (const rule of pack.rules ?? []) {
      if (rule.type !== 'approval') continue;
      rules += 1;
      const approvers = rule.effect?.approverRoles ?? rule.roles ?? [];
      const creators = (pack.roles ?? [])
        .filter(role => role.access === '*' || (role.entityPermissions ?? {})[rule.entity]?.create)
        .map(role => role.id);
      if (approvers.some(role => creators.includes(role))) selfApprovable += 1;
    }
  }
  assert.equal(rules, 387);
  assert.equal(selfApprovable, 384);
});
