// 动流程由能读回结果的角色驱动。实测:消费者产品的访客只被授予注册(create),它排在第一位,
// smoke 用它驱动 create 流,行落了库、访客读不回、刷新后「不见了」,判成「保存了但没落库」。
import assert from 'node:assert/strict';
import test from 'node:test';
import { smokeFlows } from '../scripts/smoke.mjs';

const contract = ({ visitorReads = false } = {}) => ({
  app: {
    audience: 'toc',
    entities: [],
    roles: {
      defaultRole: 'visitor',
      roles: {
        visitor: { entities: { Courier: { create: true, ...(visitorReads ? { read: true } : {}) } } },
        admin: { entities: { Courier: { read: true, create: true, update: true, delete: true } } },
      },
    },
    views: [
      { id: 'courier-approvals', type: 'List', entity: 'Courier', route: '/courier-approvals', actions: ['create', 'update', 'delete'] },
    ],
  },
});

test('a create flow is driven by a role that can read the row back, not by the first granting role', () => {
  const { flows } = smokeFlows(contract(), { max: 5 });
  const create = flows.find(flow => flow.kind === 'mutation' && flow.verb === 'create');
  assert.ok(create, 'the create flow is still planned');
  assert.equal(create.role, 'admin');
});

test('the first granting role keeps the flow when it can read too', () => {
  const { flows } = smokeFlows(contract({ visitorReads: true }), { max: 5 });
  const create = flows.find(flow => flow.kind === 'mutation' && flow.verb === 'create');
  assert.equal(create.role, 'visitor');
});
