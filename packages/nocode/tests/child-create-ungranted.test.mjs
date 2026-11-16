// 能建宿主、建不了必填子行 —— 理由见 `scripts/lib/child-create-grants.mjs` 文件头。
import test from 'node:test';
import assert from 'node:assert/strict';
import { grantsVerb, hostChildrenUngranted, requiredChildrenOf } from '../scripts/lib/child-create-grants.mjs';
import { rolesFromPayload } from '../scripts/lib/relation-readability.mjs';

const entities = [
  { name: 'Sale', label: '销售单', fields: [{ name: 'saleNo', type: 'text', required: true }, { name: 'dealer', type: 'relation', relationEntity: 'Dealer', required: true }] },
  { name: 'SaleItem', label: '销售商品', fields: [{ name: 'lineLabel', type: 'text' }, { name: 'sale', type: 'relation', relationEntity: 'Sale', required: true }] },
  { name: 'Payment', label: '付款', fields: [{ name: 'sale', type: 'relation', relationEntity: 'Sale', required: true }] },
  { name: 'Dealer', label: '经销商', fields: [{ name: 'preferredSale', type: 'relation', relationEntity: 'Sale' }] },
];

test('必填子实体从契约形状认出来,可选引用不算', () => {
  const children = requiredChildrenOf(entities);
  assert.deepEqual([...children.keys()].sort(), ['Dealer', 'Sale']);
  assert.deepEqual(children.get('Sale').map(row => row.child).sort(), ['Payment', 'SaleItem']);
  assert.equal(children.get('Dealer').length, 1, 'Sale.dealer 是必填,所以 Sale 是 Dealer 的子实体');
  assert.ok(!children.has('SaleItem'), 'Dealer.preferredSale 可选,不构成宿主关系');
});

test('三种授权拼法都认', () => {
  assert.equal(grantsVerb(true, 'create'), true);
  assert.equal(grantsVerb(['read', 'create'], 'create'), true);
  assert.equal(grantsVerb(['*'], 'delete'), true);
  assert.equal(grantsVerb(['read'], 'create'), false);
  assert.equal(grantsVerb({ read: true, create: 'record.dealer == user.tenantId' }, 'create'), true);
  assert.equal(grantsVerb({ read: true, create: false }, 'create'), false);
  assert.equal(grantsVerb(undefined, 'create'), false);
});

test('Personel 能建 Sale 不能建 SaleItem / Payment —— 一格一行;能建子行的角色与 star 角色不报', () => {
  const payload = {
    entities,
    roles: {
      developer: { access: '*', entities: {} },
      personel: { entities: { Sale: { read: true, create: true, scope: 'own' }, SaleItem: { read: true, scope: 'own' }, Payment: ['read'] } },
      yonetici: { entities: { Sale: ['read', 'create'], SaleItem: ['*'], Payment: { create: true } } },
      clerk: { entities: { Sale: { read: true, update: true }, SaleItem: { read: true } } },
    },
  };
  const rows = hostChildrenUngranted(rolesFromPayload(payload));
  assert.deepEqual(rows.map(row => `${row.role}:${row.host}>${row.child}`).sort(),
    ['personel:Sale>Payment', 'personel:Sale>SaleItem']);
  assert.equal(rows[0].via, 'sale');
  // developer 建 Dealer 下的 Sale 也不报(star);clerk 只有 update,不问。
});
