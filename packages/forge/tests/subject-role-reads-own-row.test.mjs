// 一个角色永远能读它「就是」的那一行。实测:店铺/配送员角色没有对自己实体的授权,每一页上
// 指向它们的关系(呼叫单的店铺、接单配送员)都要取目标行来标注,一页一个 403,十三条控制台错误
// 全是同一条。编译器现在给没写自身授权的 subject 角色补 `read: record.id == user.subjectId`。
import assert from 'node:assert/strict';
import path from 'node:path';
import test from 'node:test';
import { fileURLToPath } from 'node:url';

const scripts = path.join(fileURLToPath(new URL('../../..', import.meta.url)), 'packages/shared/scripts');
const { compileDomainPlan } = await import(path.join(scripts, 'generation-governance.mjs')).catch(() => ({}))
  .then(async mod => mod.compileDomainPlan ? mod : import(path.join(scripts, 'domain-plan.mjs')));

const app = {
  name: '配送交付平台', locale: 'zh-CN', audience: 'toc',
  entities: [
    { name: 'Shop', label: '店铺', primaryField: 'name', fields: [{ name: 'name', label: '店铺名称', type: 'text', required: true }, { name: 'status', label: '审批状态', type: 'status', options: [{ value: '待审批' }, { value: '已批准' }], transitions: [{ from: '待审批', to: '已批准', label: '批准' }] }] },
    { name: 'DeliveryCall', label: '呼叫单', primaryField: 'callNo', fields: [{ name: 'callNo', label: '呼叫编号', type: 'text', required: true }, { name: 'shop', label: '呼叫店铺', type: 'relation', relationEntity: 'Shop', required: true }] },
  ],
  roles: { defaultRole: 'visitor', roles: {
    visitor: { label: '访客', entities: { Shop: { create: true } } },
    shop: { label: '店铺客户', subject: { entity: 'Shop', activeWhen: { field: 'status', values: ['已批准'] } }, entities: { DeliveryCall: { read: true, create: true } } },
    owner: { label: '自带授权的店主', subject: { entity: 'Shop' }, entities: { Shop: { read: true, update: true }, DeliveryCall: { read: true } } },
    admin: { label: '管理员', access: '*' },
  } },
  views: [{ id: 'my-calls', type: 'EntityList', entity: 'DeliveryCall' }],
  navigation: [{ view: 'my-calls' }],
};

test('a subject role with no grant on its own entity may read exactly its own row', () => {
  const plan = compileDomainPlan({ app, audience: 'toc' });
  const shop = plan.policies.find(policy => policy.kind === 'role' && policy.id === 'shop');
  assert.equal(shop.definition.entities.Shop?.read, 'record.id == user.subjectId');
  assert.equal(shop.definition.entities.Shop?.update, undefined, 'read only -- nothing wider than the row');
  assert.equal(shop.definition.entities.DeliveryCall.read, 'record.shop == user.subjectId', 'the relation-bound narrowing is unchanged');
});

test('a subject role that declared its own grant keeps it word for word', () => {
  const plan = compileDomainPlan({ app, audience: 'toc' });
  const owner = plan.policies.find(policy => policy.kind === 'role' && policy.id === 'owner');
  assert.deepEqual(owner.definition.entities.Shop, { read: true, update: true });
});
