import assert from 'node:assert/strict';
import test from 'node:test';
import { loadRecordsWith } from './records-module.mjs';

const MACHINE = {
  entity: 'Order', field: 'state', fieldLabel: '状态', lifecycle: true,
  states: ['待处理', '处理中', '已完成', '已作废'],
  transitions: [
    { from: ['待处理'], to: '处理中', label: '开始处理' },
    { from: ['处理中'], to: '已完成', label: '完成' },
    { from: ['*'], to: '已作废', label: '作废' },
  ],
};
const CONTRACT = {
  app: { id: 'demo', name: 'Demo', locale: 'zh-CN' },
  roles: { defaultRole: 'admin', roles: {} },
  entities: [{ name: 'Order', label: '订单', stateField: 'state', fields: [] }],
  stateMachines: [MACHINE], actions: [], views: [], navigation: [],
};
const PERMISSIONS = {
  canRead: true, canCreate: true, canUpdate: true, canDelete: true,
  actions: true, transitions: true, updatableFields: true,
};
const order = state => ({ id: 'o1', version: 1, createdAt: 0, updatedAt: 0, state });
// `useTransitions` 读 `useActor().role`,给一条边的 `allowedRoles` 做过滤。这份契约里没有一条
// 边声明 `allowedRoles`,所以 role 取什么都不改结论 —— 但桩不给就是「调到即抛」,而这两条用例
// 测的是通配 `from` 怎么展开,不是权限。给 `defaultRole` 那个值,让判据停在它要测的那件事上。
const ACTOR = { role: 'admin' };

test('通配的边在每一个状态上都画得出来', async () => {
  const { useTransitions } = await loadRecordsWith(CONTRACT, { permissions: PERMISSIONS, actor: ACTOR });
  for (const state of ['待处理', '处理中', '已完成']) {
    const targets = useTransitions('Order', order(state)).map(item => item.to);
    assert.ok(targets.includes('已作废'), `${state} 上的「作废」不见了`);
  }
});

test('通配没有把每一条边都变成随时可走', async () => {
  const { useTransitions } = await loadRecordsWith(CONTRACT, { permissions: PERMISSIONS, actor: ACTOR });
  assert.deepEqual(useTransitions('Order', order('待处理')).map(item => item.to), ['处理中', '已作废']);
  assert.deepEqual(useTransitions('Order', order('已完成')).map(item => item.to), ['已作废'],
    '「完成」是从处理中走的,不能从已完成再走一次');
});
