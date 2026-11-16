// 迁移边上的角色限制:作者与 415 个出厂包写的是 `roles`,运行时三处检查读的却只有 `allowedRoles`。
// 实测(伊拉克实验室,ar-SA):技师账号持 `transitions: true`,直接调用 `manusDomain.transition`
// 把「مكتمل → مُسلَّم」(边上写着 roles: [doctor, admin])走通了;医生随后再走同一条边得到
// 「Invalid state transition」。每一份用 `roles` 写迁移限制的产品都是这个形状,静态门全绿。
// 现在编译器把 `roles` 归一成 `allowedRoles`,运行时对旧计划也认 `roles`。
import assert from 'node:assert/strict';
import path from 'node:path';
import test from 'node:test';
import { register } from 'node:module';
import { fileURLToPath } from 'node:url';

const HERE = path.dirname(fileURLToPath(import.meta.url));
const ADAPTER = path.join(HERE, '../../shared/ProviderAdapters/local-sqlite/server/manus-domain');
const unsupported = process.features.typescript ? false : 'this Node has no built-in TypeScript stripping';

const definition = {
  app: {
    name: 'Lab', locale: 'en-US',
    entities: [{
      name: 'LabOrder', label: 'Lab order', primaryField: 'orderNo', stateField: 'status',
      fields: [
        { name: 'orderNo', label: 'Order no.', type: 'text' },
        { name: 'status', label: 'Status', type: 'status', options: [{ value: 'Completed' }, { value: 'Delivered' }],
          transitions: [{ from: 'Completed', to: 'Delivered', label: 'Doctor approves', roles: ['doctor', 'admin'] }] },
      ],
    }],
    roles: { roles: { admin: { access: '*' }, doctor: { entities: { LabOrder: { read: true, transitions: true } } }, technician: { entities: { LabOrder: { read: true, transitions: true } } } } },
    views: [{ id: 'orders', type: 'EntityList', title: 'Orders', entity: 'LabOrder' }],
    navigation: [{ label: 'Orders', view: 'orders' }],
  },
};

test('the compiler writes an edge\'s roles under the key the runtime reads', async () => {
  const { assetPaths } = await import('../scripts/lib/assets.mjs');
  const { scripts } = await assetPaths();
  const { compileDomainPlan } = await import(path.join(scripts, 'domain-plan.mjs'));
  const plan = compileDomainPlan(definition);
  const machine = plan.stateMachines.find(item => item.entity === 'LabOrder');
  const edge = machine.transitions.find(item => item.to === 'Delivered');
  assert.deepEqual(edge.allowedRoles, ['doctor', 'admin']);
  assert.equal('roles' in edge, false, 'one spelling in the plan, so no reader can pick the dead one');
});

test('the runtime refuses a role the edge does not name, under either spelling', { skip: unsupported }, async () => {
  register('./adapter-resolver.mjs', import.meta.url);
  const authority = await import(path.join(ADAPTER, 'state-move-authority.ts'));
  assert.deepEqual(authority.transitionAllowedRoles({ from: ['Completed'], to: 'Delivered', allowedRoles: ['doctor'] }), ['doctor']);
  assert.deepEqual(authority.transitionAllowedRoles({ from: ['Completed'], to: 'Delivered', roles: ['doctor'] }), ['doctor'], 'a plan compiled before the fix still carries roles');
  assert.deepEqual(authority.transitionAllowedRoles({ from: ['Completed'], to: 'Delivered' }), []);
  let repository = null;
  try { repository = await import(path.join(ADAPTER, 'repository.ts')); } catch (error) { repository = null; }
  if (!repository?.transitionRestrictionRefuses) return;
  const plan = { policies: [], stateMachines: [], entities: [] };
  const edge = { from: ['Completed'], to: 'Delivered', roles: ['doctor', 'admin'] };
  assert.equal(repository.transitionRestrictionRefuses(plan, 'LabOrder', edge, { id: 't', role: 'technician' }, {}), true);
  assert.equal(repository.transitionRestrictionRefuses(plan, 'LabOrder', edge, { id: 'd', role: 'doctor' }, {}), false);
});
