import assert from 'node:assert/strict';
import test from 'node:test';
import { loadRecordsWith } from './records-module.mjs';

// Which machine `stateMachineFor(entity)` drives when the entity has more than one.
//
// The template ships this helper and every authored page reads it: the lifecycle
// stepper, the state badge, the command row. On the catalogue that started this,
// `Product` compiles to two machines -- `category` (a taxonomy: options, no transitions)
// declared first, and `publishState` carrying the real lifecycle -- and taking the first
// match returned the taxonomy. `useTransitions` saw `lifecycle: false`, returned nothing,
// and four of five roles opened a Product with no lifecycle controls at all.
//
// Preferring the transitions-carrying machine fixed that and introduced the opposite
// defect: an entity with *two* real lifecycles, one of them named by the contract's own
// `stateField`, had the other one driven -- an inference outranking the author's
// declaration, which nothing in the pack could then override. Three readings, in order:
// a named field, then the declared `stateField`, then the transitions inference.
//
// Exercised rather than read. `records.ts` is shipped source with a path alias and a
// react import, so it is copied beside stubs for what it imports and run -- the same
// function the product calls, on a contract written for the test.


const TAXONOMY = {
  entity: 'Product', field: 'category', fieldLabel: 'Category', lifecycle: false,
  states: ['Sofa', 'Chair'], transitions: [],
};
const LIFECYCLE = {
  entity: 'Product', field: 'publishState', fieldLabel: 'Publish state', lifecycle: true,
  states: ['Draft', 'Published'],
  transitions: [{ from: ['Draft'], to: 'Published', label: 'Publish' }],
};
const contractWith = (entities, stateMachines) => ({
  app: { id: 'demo', name: 'Demo', locale: 'en' },
  roles: { defaultRole: 'admin', roles: {} },
  entities, stateMachines, actions: [], views: [], navigation: [],
});

test('the taxonomy declared first does not outrank the lifecycle beside it', async () => {
  const { stateMachineFor } = await loadRecordsWith(contractWith(
    [{ name: 'Product', label: 'Product', stateField: null, fields: [] }],
    [TAXONOMY, LIFECYCLE],
  ));
  assert.equal(stateMachineFor('Product')?.field, 'publishState');
  // Asked by name, the taxonomy is returned: a badge over one is a real thing to draw.
  assert.equal(stateMachineFor('Product', 'category')?.field, 'category');
  assert.equal(stateMachineFor('Product', 'title'), null);
  assert.equal(stateMachineFor('Missing'), null);
});

test("the entity's declared stateField outranks the transitions inference", async () => {
  // Two real lifecycles, and the contract names one. This is the case the inference
  // alone gets wrong in a way no pack can correct.
  const fulfilment = {
    entity: 'Order', field: 'fulfilment', fieldLabel: 'Fulfilment', lifecycle: true,
    states: ['Packing', 'Shipped'],
    transitions: [{ from: ['Packing'], to: 'Shipped', label: 'Ship' }],
  };
  const billing = {
    entity: 'Order', field: 'billing', fieldLabel: 'Billing', lifecycle: true,
    states: ['Unbilled', 'Invoiced'],
    transitions: [{ from: ['Unbilled'], to: 'Invoiced', label: 'Invoice' }],
  };
  const { stateMachineFor } = await loadRecordsWith(contractWith(
    [{ name: 'Order', label: 'Order', stateField: 'billing', fields: [] }],
    [fulfilment, billing],
  ));
  assert.equal(stateMachineFor('Order')?.field, 'billing',
    'the declared field, not the first machine that happens to carry transitions');
  assert.equal(stateMachineFor('Order', 'fulfilment')?.field, 'fulfilment',
    'and naming the other one still reaches it');
});

test('nothing declared and nothing with transitions still answers', async () => {
  // An entity with only a taxonomy has no lifecycle, and still reports the machine it
  // has -- the badge is drawable, it is just not drivable. `useTransitions` is what
  // refuses to drive it, by reading `lifecycle`.
  const { stateMachineFor } = await loadRecordsWith(contractWith(
    [{ name: 'Product', label: 'Product', stateField: null, fields: [] }],
    [TAXONOMY],
  ));
  assert.equal(stateMachineFor('Product')?.field, 'category');
  assert.equal(stateMachineFor('Product')?.lifecycle, false);
});

test('a declared stateField naming no machine falls back rather than blanking', async () => {
  // A contract defect -- `unreachableCommandTargets` is where it gets named. Returning
  // null here would answer it by drawing nothing, which hides the defect in the product.
  const { stateMachineFor } = await loadRecordsWith(contractWith(
    [{ name: 'Product', label: 'Product', stateField: 'ghost', fields: [] }],
    [TAXONOMY, LIFECYCLE],
  ));
  assert.equal(stateMachineFor('Product')?.field, 'publishState');
});
