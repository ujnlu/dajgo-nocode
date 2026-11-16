// A payload carrying only a `navigation` entry was refused as "nothing to add" even though
// `navigation` is applied whenever it rides along with other content -- so surfacing an
// already-compiled View in the sidebar meant inventing filler beside it. Measured on a sales
// console whose `graficos` View was compiled but unlisted.
import test from 'node:test';
import assert from 'node:assert/strict';
import { validateExtension } from '../scripts/extend-contract.mjs';

const contract = () => ({ app: {
  entities: [{ name: 'Sale', label: '销售', fields: [{ name: 'amount', type: 'currency' }] }],
  views: [{ id: 'sales', type: 'EntityList', entity: 'Sale', title: '销售' }, { id: 'graficos', type: 'Chart', entity: 'Sale', title: '图表' }],
  navigation: [{ view: 'sales', label: '销售' }],
} });
const said = fn => { try { fn(); return ''; } catch (error) { return [...(error.problems ?? []), error.message].join(' | '); } };

test('a navigation-only payload is something to add', () => {
  assert.doesNotThrow(() => validateExtension(contract(), { navigation: [{ view: 'graficos' }] }));
});

test('a navigation entry naming an unknown or already-listed view is refused', () => {
  assert.match(said(() => validateExtension(contract(), { navigation: [{ view: 'ghost' }] })), /names view ghost/u);
  assert.match(said(() => validateExtension(contract(), { navigation: [{ view: 'sales' }] })), /already lists view sales/u);
  // A group heading names no view; it is carried, not refused.
  assert.doesNotThrow(() => validateExtension(contract(), { navigation: [{ label: '分组' }, { viewId: 'graficos' }] }));
});

test('an empty payload is still refused, and the refusal now names navigation', () => {
  assert.match(said(() => validateExtension(contract(), {})), /nothing to add: .*navigation entry/u);
});
