// 运行时播种器与计划侧同一条规则:账号表必播种;按行作用域的 read 也算读。
// 实测:`toc` 配送平台的 Shop/Courier/DeliveryCall 计划各写了 6/7/10 行,`buildDemoFixtures`
// 一行不播 —— 管理员是 `access: '*'`(刻意不算后台),店铺/配送员的 read 被 subject 绑定改写成
// `record.x == user.subjectId`(原先不算读)。verify 的 `seeding` 门红了三条,全部指向这里。
import assert from 'node:assert/strict';
import path from 'node:path';
import test from 'node:test';
import { register } from 'node:module';
import { fileURLToPath } from 'node:url';

const HERE = path.dirname(fileURLToPath(import.meta.url));
const ADAPTER = path.join(HERE, '../../shared/ProviderAdapters/local-sqlite/server/manus-domain');
const unsupported = process.features.typescript ? false : 'this Node has no built-in TypeScript stripping';
let fixtures = null;
test.before(async () => {
  if (unsupported) return;
  register('./adapter-resolver.mjs', import.meta.url);
  fixtures = await import(path.join(ADAPTER, 'demo-fixtures.ts'));
});

const status = { name: 'status', label: '审批状态', sourceType: 'status', logicalType: 'string', nullable: false,
  options: [{ value: '待审批' }, { value: '已批准' }, { value: '已拒绝' }] };
const plan = {
  audience: 'toc',
  entities: [
    { name: 'Shop', label: '店铺', primaryField: 'name', stateField: 'status', fields: [{ name: 'name', label: '店铺名称', sourceType: 'text', logicalType: 'string', nullable: false }, status] },
    { name: 'Courier', label: '配送员', primaryField: 'name', stateField: 'status', fields: [{ name: 'name', label: '姓名', sourceType: 'text', logicalType: 'string', nullable: false }, status] },
    { name: 'DeliveryCall', label: '呼叫单', primaryField: 'callNo', stateField: 'status', fields: [
      { name: 'callNo', label: '呼叫编号', sourceType: 'text', logicalType: 'string', nullable: false },
      { name: 'shop', label: '呼叫店铺', sourceType: 'relation', logicalType: 'string', nullable: false, relationEntity: 'Shop' },
      { name: 'status', label: '呼叫状态', sourceType: 'status', logicalType: 'string', nullable: false, options: [{ value: '待接单' }, { value: '已接单' }] },
    ] },
  ],
  stateMachines: [
    { entity: 'Shop', field: 'status', states: [{ value: '待审批' }, { value: '已批准' }, { value: '已拒绝' }], transitions: [{ from: ['待审批'], to: '已批准', label: '批准' }] },
    { entity: 'Courier', field: 'status', states: [{ value: '待审批' }, { value: '已批准' }], transitions: [{ from: ['待审批'], to: '已批准', label: '批准' }] },
    { entity: 'DeliveryCall', field: 'status', states: [{ value: '待接单' }, { value: '已接单' }], transitions: [{ from: ['待接单'], to: '已接单', label: '接单' }] },
  ],
  policies: [
    { kind: 'role', id: 'visitor', definition: { entities: { Courier: { create: true }, Shop: { create: true } } } },
    { kind: 'role', id: 'shop', definition: { subject: { entity: 'Shop', activeWhen: { field: 'status', values: ['已批准'] } }, entities: { DeliveryCall: { read: 'record.shop == user.subjectId', create: true, transitions: true } } } },
    { kind: 'role', id: 'courier', definition: { subject: { entity: 'Courier' }, entities: { DeliveryCall: { read: 'record.status == "待接单" || record.courier == user.subjectId', transitions: true } } } },
    { kind: 'role', id: 'admin', definition: { access: '*' } },
  ],
  workflows: [],
  authentication: { enabled: false, loginRequired: false },
  authorization: { defaultRole: 'visitor', localDemoRole: 'visitor', accessPolicy: 'owner' },
};
const planned = { entities: [
  { entity: 'Shop', mode: 'initial-data', records: [{ name: '鲜果时光', status: '已批准' }, { name: '花间集', status: '待审批' }] },
  { entity: 'Courier', mode: 'initial-data', records: [{ name: '张伟', status: '已批准' }] },
  { entity: 'DeliveryCall', mode: 'initial-data', records: [{ callNo: 'CALL-001', shop: '鲜果时光', status: '待接单' }] },
] };

test('a scoped read plus a transitions grant makes the entity operator-managed', { skip: unsupported }, () => {
  assert.equal(fixtures.isOperatorManagedEntity(plan, 'DeliveryCall', '呼叫单'), true);
  const bare = { ...plan, policies: plan.policies.map(p => p.id === 'shop' || p.id === 'courier' ? { ...p, definition: { ...p.definition, entities: { DeliveryCall: { read: true, transitions: false } } } } : p) };
  assert.equal(fixtures.isOperatorManagedEntity(bare, 'DeliveryCall', '呼叫单'), false, 'reading without the lifecycle grant is still not a work queue');
});

test('account tables and the queue they drive are seeded in a toc product', { skip: unsupported }, () => {
  // `buildDemoFixtures(plan, now, fixturePlan)` returns one `{ entity, id, data }` per row.
  const built = fixtures.buildDemoFixtures(plan, undefined, planned);
  const countOf = name => built.filter(row => row.entity === name).length;
  assert.ok(built.length > 0, 'nothing was seeded');
  assert.equal(countOf('Shop'), 2, `rows by entity: ${JSON.stringify(built.map(row => row.entity))}`);
  assert.equal(countOf('Courier'), 1);
  assert.equal(countOf('DeliveryCall'), 1);
});
