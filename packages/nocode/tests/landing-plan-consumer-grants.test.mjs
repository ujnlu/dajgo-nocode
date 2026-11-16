// 落地页只画访客能读或能创建的实体。View 列出的实体原先跳过读权限检查,一份配送平台的公开首页
// 因此画了「呼叫单」「配送员」两个区块,各打一个 403,浏览器 QA 数成两条错误。
import assert from 'node:assert/strict';
import test from 'node:test';

const CAN_LOAD_TS = Boolean(process.features?.typescript);
const plan = CAN_LOAD_TS ? await import('../template-fragment/structures/landing-plan.ts') : {};
const skip = CAN_LOAD_TS ? false : `node ${process.versions.node} cannot load .ts without a flag`;

const COURIER = { name: 'Courier', label: '配送员', primaryField: 'name', fields: [
  { name: 'name', label: '姓名', type: 'text' }, { name: 'phone', label: '联系电话', type: 'text' },
  { name: 'vehicleType', label: '车辆类型', type: 'select' }, { name: 'serviceArea', label: '服务区域', type: 'text' } ] };
const CALL = { name: 'DeliveryCall', label: '呼叫单', primaryField: 'callNo', fields: [
  { name: 'callNo', label: '呼叫编号', type: 'text' }, { name: 'pickupAddress', label: '取货地址', type: 'text' } ] };
const NOTICE = { name: 'Notice', label: '平台公告', primaryField: 'title', fields: [
  { name: 'title', label: '标题', type: 'text' }, { name: 'body', label: '正文', type: 'longText' } ] };
const contract = {
  defaultRole: 'visitor',
  roles: [{ id: 'visitor', entityPermissions: { Courier: { create: true }, Notice: { read: true } } }, { id: 'admin', entityPermissions: {} }],
  entities: [COURIER, CALL, NOTICE],
  stateMachines: [],
};

test('an entity the visitor may neither read nor create is not a section, even when a View lists it', { skip }, () => {
  const result = plan.planLanding(contract, { viewEntities: ['DeliveryCall', 'Courier', 'Notice'], primaryEntity: null, regions: [] });
  const entities = result.sections.map(section => section.entity);
  assert.ok(!entities.includes('DeliveryCall'), `呼叫单 is the admin's page: ${entities.join(',')}`);
  assert.ok(entities.includes('Notice'), 'a readable listed entity stays');
});

test('a create-only listed entity stays as the form preview, which fetches no rows', { skip }, () => {
  const result = plan.planLanding(contract, { viewEntities: ['Courier', 'Notice'], primaryEntity: null, regions: [] });
  // The create-only entity is what the page's call to action submits: it becomes the
  // primary entity (the hero's button) and, when nothing else fills the body, its
  // field list. Either way no section over it fetches rows.
  const courier = result.sections.find(section => section.entity === 'Courier');
  assert.ok(result.primaryEntity === 'Courier' || courier?.pattern === 'collects',
    `expected the visitor's own submission as CTA or form preview, got primary=${result.primaryEntity} sections=${JSON.stringify(result.sections.map(s => s.entity + ':' + s.pattern))}`);
  assert.ok(!result.sections.some(section => section.entity === 'Courier' && section.pattern !== 'collects' && section.pattern !== 'process'));
});
