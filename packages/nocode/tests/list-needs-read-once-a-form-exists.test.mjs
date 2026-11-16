// 记录面由读得到它的角色进。「只会新建的角色把列表当表单」这条回退,只在产品没为该实体声明
// EntityForm 时保留 —— 声明了表单,访客就该走表单,而不是进一张它一行都读不到的审批队列。
import assert from 'node:assert/strict';
import test from 'node:test';
import { navigationAccess } from '../scripts/navigation-access.mjs';

const roles = [
  { id: 'visitor', label: '访客', entityPermissions: { Courier: { create: true } } },
  { id: 'admin', label: '管理员', entityPermissions: { Courier: { read: true, create: true, update: true, delete: true } } },
];
const withForm = {
  defaultRole: 'visitor', roles,
  views: [
    { id: 'courier-register', archetype: 'EntityForm', entities: ['Courier'] },
    { id: 'courier-approvals', archetype: 'EntityList', entities: ['Courier'] },
  ],
  navigation: [{ view: 'courier-register' }, { view: 'courier-approvals' }],
};
const withoutForm = { ...withForm, views: [withForm.views[1]], navigation: [{ view: 'courier-approvals' }] };

test('a create-only role is steered to the form: the list it cannot read is not among its destinations', () => {
  const report = navigationAccess(withForm);
  const visitor = report.roles.find(row => row.role === 'visitor');
  assert.equal(visitor.reach, 1, 'the register form, and nothing else');
  const admin = report.roles.find(row => row.role === 'admin');
  assert.equal(admin.reach, 2, 'a reading role reaches both');
});

test('with no form declared, the list stays the create-only role\'s one door', () => {
  const report = navigationAccess(withoutForm);
  assert.equal(report.roles.find(row => row.role === 'visitor').reach, 1);
});
