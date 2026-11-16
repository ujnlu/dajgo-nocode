import assert from 'node:assert/strict';
import test from 'node:test';
import { compileDomainPlan } from '../packages/shared/scripts/domain-plan.mjs';

function planFor(fields) {
  const contract = { app: { name: 'Field types', entities: [{ name: 'Reservation', fields }] } };
  return compileDomainPlan(contract).entities[0].fields;
}

test('free-text field types authored by a pack compile to the text logical type', () => {
  const fields = planFor([
    { name: 'specialNeeds', type: 'textarea' },
    { name: 'itinerary', type: 'longText' },
    { name: 'summary', type: 'richText' },
  ]);
  assert.deepEqual(
    fields.map(field => [field.name, field.sourceType, field.logicalType]),
    [
      ['itinerary', 'longText', 'text'],
      ['specialNeeds', 'textarea', 'text'],
      ['summary', 'richText', 'text'],
    ],
  );
});

test('field types resolve regardless of casing and word separators', () => {
  const fields = planFor([
    { name: 'notes', type: 'LONG_TEXT' },
    { name: 'tags', type: 'multi-select', options: ['a', 'b'] },
  ]);
  assert.deepEqual(
    fields.map(field => field.logicalType),
    ['text', 'enum'],
  );
});

test('an unknown field type still fails the domain plan with its entity and field named', () => {
  assert.throws(
    () => planFor([{ name: 'mystery', type: 'wormhole' }]),
    /DOMAIN_PLAN_UNSUPPORTED: Reservation\.mystery field type wormhole/u,
  );
});
