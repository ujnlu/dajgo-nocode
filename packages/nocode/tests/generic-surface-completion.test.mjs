import assert from 'node:assert/strict';
import test from 'node:test';
import { genericSurfaceExtension } from '../scripts/generic-surface-completion.mjs';

const contractWith = ({ entities, views = [], roles, navigation = [] }) => ({
  audience: 'tob',
  app: {
    entities,
    views,
    navigation,
    roles: roles ?? {
      defaultRole: 'operator',
      roles: {
        operator: { entities: Object.fromEntries(entities.map(entity => [entity.name, {
          read: true, create: true, update: true, delete: false,
        }])) },
        super_admin: { access: '*' },
      },
    },
  },
});

test('为请求点名但没有页面的实体补一个通用管理页', () => {
  const contract = contractWith({
    entities: [{ name: 'ServiceTicket', label: '服务请求', primaryField: 'ticketNo', fields: [] }],
  });
  const completion = genericSurfaceExtension(contract, new Map([['ServiceTicket', 'prompt']]));

  assert.deepEqual(completion.payload.views, [{
    id: 'service-ticket-management',
    type: 'EntityList',
    title: '服务请求管理',
    entity: 'ServiceTicket',
    actions: ['create', 'update', 'delete'],
  }]);
  assert.deepEqual(completion.payload.navigation, [{
    label: '服务请求管理',
    view: 'service-ticket-management',
  }]);
  assert.deepEqual(completion.report.addedViews, [{
    entity: 'ServiceTicket', view: 'service-ticket-management', reason: 'unbuilt',
  }]);
});

test('包补充实体没有页面时保持不动', () => {
  const contract = contractWith({ entities: [{ name: 'AuditLog', label: '审计日志' }] });
  assert.equal(
    genericSurfaceExtension(contract, { AuditLog: 'pack-supplement' }),
    null,
  );
});

test('把已授权但未露出的 CRUD 动词加到能绘制它的现有列表页', () => {
  const contract = contractWith({
    entities: [{ name: 'Customer', label: '客户' }],
    views: [{
      id: 'customer-management', type: 'EntityList', title: '客户管理',
      entity: 'Customer', actions: ['create', 'update'],
    }],
  });
  const completion = genericSurfaceExtension(contract, { Customer: 'prompt' });

  assert.deepEqual(completion.payload, {
    views: [{ id: 'customer-management', actions: ['delete'] }],
  });
  assert.deepEqual(completion.report.amendedViews, [{
    entity: 'Customer', view: 'customer-management', actions: ['delete'],
  }]);
});

test('现有页面不能绘制缺失动词时补列表页而不是塞入错误组件', () => {
  const contract = contractWith({
    entities: [{ name: 'Job', label: '工单' }],
    views: [{
      id: 'job-form', type: 'EntityForm', title: '新建工单',
      entity: 'Job', actions: ['create'],
    }],
  });
  const completion = genericSurfaceExtension(contract, { Job: 'prompt' });

  assert.equal(completion.payload.views.length, 1);
  assert.deepEqual(completion.payload.views[0], {
    id: 'job-management', type: 'EntityList', title: '工单管理', entity: 'Job',
    actions: ['create', 'update', 'delete'],
  });
  assert.deepEqual(completion.payload.navigation, [{ label: '工单管理', view: 'job-management' }]);
});

test('生成的 id 与已有 View 冲突时稳定追加序号', () => {
  const contract = contractWith({
    entities: [{ name: 'ServiceTicket', label: '服务请求' }],
    views: [{ id: 'service-ticket-management', type: 'Dashboard', title: '服务概览' }],
  });
  const completion = genericSurfaceExtension(contract, { ServiceTicket: 'prompt' });
  assert.equal(completion.payload.views[0].id, 'service-ticket-management-2');
  assert.equal(completion.payload.navigation[0].view, 'service-ticket-management-2');
});

test('已有页面已露出全部授权动词时不产生扩展', () => {
  const contract = contractWith({
    entities: [{ name: 'Customer', label: '客户' }],
    views: [{
      id: 'customer-management', type: 'EntityList', title: '客户管理',
      entity: 'Customer', actions: ['create', 'update', 'delete'],
    }],
  });
  assert.equal(genericSurfaceExtension(contract, { Customer: 'prompt' }), null);
});

test('只修需求自己的动作缺口，不改包补充实体的动作设计', () => {
  const contract = contractWith({
    entities: [{ name: 'Customer', label: '客户' }, { name: 'ReferenceCode', label: '代码表' }],
    views: [
      { id: 'customers', type: 'EntityList', entity: 'Customer', actions: ['create', 'update'] },
      { id: 'codes', type: 'EntityList', entity: 'ReferenceCode', actions: ['create', 'update'] },
    ],
  });
  const completion = genericSurfaceExtension(contract, {
    Customer: 'prompt', ReferenceCode: 'pack-supplement',
  });
  assert.deepEqual(completion.payload.views, [{ id: 'customers', actions: ['delete'] }]);
});

test('共享实体没有任何可读角色时不补管理页，也不改变授权', () => {
  const contract = contractWith({
    entities: [{ name: 'Admin', label: '管理员' }, { name: 'Routine', label: '训练计划' }],
    roles: { defaultRole: 'client', roles: { client: { entities: {
      Admin: { read: false, create: false, update: false, delete: false },
      Routine: { read: 'record.client == user.id' },
    } } } },
  });
  const before = structuredClone(contract);
  const completion = genericSurfaceExtension(contract, { Admin: 'prompt', Routine: 'prompt' });
  assert.deepEqual(completion.report.addedViews, [{
    entity: 'Routine', view: 'routine-management', reason: 'unbuilt',
  }]);
  assert.equal(completion.payload.views.some(view => view.entity === 'Admin'), false);
  assert.deepEqual(contract, before);
});

test('只有提交权限时不为访客补不可读的管理列表', () => {
  const contract = contractWith({
    entities: [{ name: 'Application', label: '申请' }],
    views: [{ id: 'apply', entity: 'Application', type: 'EntityForm', actions: ['create'] }],
    roles: { defaultRole: 'visitor', roles: { visitor: { entities: {
      Application: { read: false, create: true },
    } } } },
  });
  assert.equal(genericSurfaceExtension(contract, { Application: 'prompt' }), null);
});

test('默认角色不可读但另一角色可读时仍补需求管理页', () => {
  const contract = contractWith({
    entities: [{ name: 'Admin', label: '管理员' }],
    roles: { defaultRole: 'client', roles: {
      client: { entities: { Admin: { read: false } } },
      trainer: { entities: { Admin: { read: true, create: true } } },
    } },
  });
  const completion = genericSurfaceExtension(contract, { Admin: 'prompt' });
  assert.equal(completion.payload.views[0].entity, 'Admin');
  assert.deepEqual(completion.payload.views[0].actions, ['create']);
});
