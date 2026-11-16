// 账号表的第一条种子要能登录:`activeWhen` 的取值排到最前,集合不变。
import assert from 'node:assert/strict';
import test from 'node:test';
import { activeFirstStates } from '../scripts/fixtures.mjs';

const definition = { app: { roles: { defaultRole: 'visitor', roles: {
  visitor: { entities: {} },
  shop: { subject: { entity: 'Shop', activeWhen: { field: 'status', values: ['已批准'] } } },
  admin: { access: '*' },
} } } };

test('the activeWhen states come first for the entity a role signs in as', () => {
  assert.deepEqual(activeFirstStates(['待审批', '已批准', '已拒绝', '已停用'], 'Shop', definition), ['已批准', '待审批', '已拒绝', '已停用']);
});

test('an entity nobody signs in as keeps its declared order, and so does one whose activeWhen names no declared state', () => {
  assert.deepEqual(activeFirstStates(['待接单', '已接单'], 'DeliveryCall', definition), ['待接单', '已接单']);
  const odd = { app: { roles: { roles: { shop: { subject: { entity: 'Shop', activeWhen: { field: 'status', values: ['启用'] } } } } } } };
  assert.deepEqual(activeFirstStates(['待审批', '已批准'], 'Shop', odd), ['待审批', '已批准']);
});

test('the flat roles map spelling is read too', () => {
  const flat = { app: { roles: { courier: { subject: { entity: 'Courier', activeWhen: { field: 'status', values: ['已批准', '已停用'] } } } } } };
  assert.deepEqual(activeFirstStates(['待审批', '已批准', '已拒绝', '已停用'], 'Courier', flat), ['已批准', '已停用', '待审批', '已拒绝']);
});
