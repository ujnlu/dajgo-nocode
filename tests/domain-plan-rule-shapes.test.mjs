import assert from 'node:assert/strict';
import test from 'node:test';
import { compileDomainPlan } from '../packages/shared/scripts/domain-plan.mjs';

const ENTITY = { name: 'Product', fields: [{ name: 'id', type: 'id' }] };

function policiesFor(rules) {
  const contract = { app: { name: 'Rules', entities: [ENTITY], rules } };
  return compileDomainPlan(contract).policies.filter(policy => policy.kind === 'rule');
}

function isRecord(value) {
  return Boolean(value) && typeof value === 'object' && !Array.isArray(value);
}

test('a rule group authored as prose statements stays one policy with a record definition', () => {
  const policies = policiesFor({
    validation: ['price stays positive', 'sku stays unique'],
    retention: 'orders are kept for seven years',
  });
  assert.deepEqual(policies, [
    { kind: 'rule', id: 'retention', definition: { statement: 'orders are kept for seven years' } },
    { kind: 'rule', id: 'validation', definition: { statements: ['price stays positive', 'sku stays unique'] } },
  ]);
});

test('a rule group authored as a list of rules keeps every rule enforceable under its group', () => {
  const policies = policiesFor({
    assignment: [
      { id: 'own_product', type: 'assignment', entity: 'Product', effect: { set: { owner: '$user.id' } } },
      { type: 'assignment', entity: 'Product', roles: ['operator'] },
    ],
  });
  assert.deepEqual(policies.map(policy => [policy.id, policy.group]), [
    ['assignment.1', 'assignment'],
    ['assignment.own_product', 'assignment'],
  ]);
  assert.deepEqual(
    policies.find(policy => policy.id === 'assignment.own_product')?.definition,
    { id: 'own_product', type: 'assignment', entity: 'Product', effect: { set: { owner: '$user.id' } } },
  );
});

test('every compiled policy definition is a record, which is what the server plan declares', () => {
  const policies = policiesFor({
    validation: ['price stays positive'],
    sharing: { Product_owner_scope: { type: 'sharing', entity: 'Product', roles: ['operator'] } },
    visibility: [{ type: 'visibility', effect: { visible: true, view: 'catalog' } }],
  });
  assert.ok(policies.length > 0);
  assert.ok(policies.every(policy => isRecord(policy.definition)));
});

test('nested rule groups and empty groups compile exactly as before', () => {
  const policies = policiesFor({
    validation: {},
    sharing: { Product_owner_scope: { type: 'sharing', entity: 'Product', roles: ['operator'] } },
  });
  assert.deepEqual(policies, [
    {
      kind: 'rule',
      id: 'sharing.Product_owner_scope',
      group: 'sharing',
      definition: { type: 'sharing', entity: 'Product', roles: ['operator'] },
    },
  ]);
});
