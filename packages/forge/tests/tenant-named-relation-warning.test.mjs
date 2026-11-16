// 列名 `tenant` / `tenantId` 在运行时是范围列:一个指向别的实体的关系列用了这个名字,创建时会被
// 盖成测试身份的合成租户(`demo-tenant-…`),线上 400 `reference is unavailable`,vitest 里却能过。
// 实测一份支付平台的 `PaymentRequest.tenant`。derive 现在报 warning,不拒绝。
import test from 'node:test';
import assert from 'node:assert/strict';
import { tenantNamedRelations } from '../scripts/derive-domain.mjs';

test('指向别的实体的 tenant / tenantId 关系列被点名', () => {
  const named = tenantNamedRelations({ entities: [
    { name: 'PaymentRequest', fields: [{ name: 'tenant', type: 'relation', relationEntity: 'Tenant' }, { name: 'payer', type: 'relation', relationEntity: 'Payer' }] },
    { name: 'Payment', fields: [{ name: 'tenantId', type: 'relation', relationEntity: 'Tenant' }] },
    { name: 'Tenant', fields: [{ name: 'tenant', type: 'text' }] },
  ] });
  assert.deepEqual(named, ['PaymentRequest.tenant', 'Payment.tenantId']);
});

test('没有这样的列时安静', () => {
  assert.deepEqual(tenantNamedRelations({ entities: [{ name: 'A', fields: [{ name: 'creditore', type: 'relation', relationEntity: 'B' }] }] }), []);
  assert.deepEqual(tenantNamedRelations({}), []);
});
