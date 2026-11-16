// 一个叫 `tenant` 的关系列不是租户戳。
//
// 支付平台声明 `PaymentRequest.tenant` → `Tenant`(关系),经销商角色是 Tenant 的 subject;
// `applyCreateAuthorityFields` 只看名字,把 `actor.tenantId`(demo-tenant 哈希)盖了上去 ——
// 盖过客户端的值、也盖过主体绑定写的行 id ——于是每次新建都答「tenant: reference is unavailable」。
// admin 没有 tenantId 才侥幸通过。真跑适配器函数,不读源码。
import assert from 'node:assert/strict';
import path from 'node:path';
import test from 'node:test';
import { register } from 'node:module';
import { fileURLToPath } from 'node:url';

const HERE = path.dirname(fileURLToPath(import.meta.url));
const ADAPTER = path.join(HERE, '../../shared/ProviderAdapters/local-sqlite/server/manus-domain');
const unsupported = process.features.typescript ? false : 'this Node has no built-in TypeScript stripping';
let subject = null;
test.before(async () => { if (unsupported) return; register('./adapter-resolver.mjs', import.meta.url); subject = await import(path.join(ADAPTER, 'repository.ts')); });

const actor = { id: 'account:Tenant:initial-tenant-1', role: 'tenant', subjectId: 'initial-tenant-1', subjectEntity: 'Tenant', tenantId: 'demo-tenant-a5iq6w' };

test('a relation column named tenant keeps the value it was given', { skip: unsupported }, () => {
  const entity = { name: 'PaymentRequest', fields: [
    { name: 'requestNo', sourceType: 'text', logicalType: 'string' },
    { name: 'tenant', sourceType: 'relation', logicalType: 'relation', relation: 'Tenant' },
  ] };
  const out = subject.applyCreateAuthorityFields(entity, { requestNo: 'PR-1', tenant: 'initial-tenant-1' }, actor, []);
  assert.equal(out.tenant, 'initial-tenant-1');
  const empty = subject.applyCreateAuthorityFields(entity, { requestNo: 'PR-2' }, actor, []);
  assert.equal(empty.tenant, undefined, '空着也不用哈希去填 —— 主体绑定会用行 id 填它');
});

test('a plain column named tenant / tenantId is still stamped with the actor scope', { skip: unsupported }, () => {
  const entity = { name: 'Ticket', fields: [
    { name: 'title', sourceType: 'text', logicalType: 'string' },
    { name: 'tenant', sourceType: 'text', logicalType: 'string' },
    { name: 'tenantId', sourceType: 'text', logicalType: 'string' },
  ] };
  const out = subject.applyCreateAuthorityFields(entity, { title: 'x', tenant: 'somebody-else' }, actor, []);
  assert.equal(out.tenant, 'demo-tenant-a5iq6w');
  assert.equal(out.tenantId, 'demo-tenant-a5iq6w');
});
