// `documents` / `reports` were not something `extend` counted as an addition: a payload carrying
// only a printable layout was refused as empty ("nothing to add"), while `derive` on the same
// app reported NOCODE_EXPORT_SURFACE_UNDECLARED for the pdf-lib scaffold had installed. The
// only route to one layout was a full `redomain`. Measured on a household expense tracker.
import test from 'node:test';
import assert from 'node:assert/strict';
import { validateExtension } from '../scripts/extend-contract.mjs';

const contract = () => ({ app: { entities: [{ name: 'Expense', label: '支出', fields: [{ name: 'amount', type: 'currency' }] }], views: [], documents: [{ id: 'old', entity: 'Expense', kind: 'receipt', fields: [] }] } });
const said = fn => { try { fn(); return ''; } catch (error) { return [...(error.problems ?? []), error.message].join(' | '); } };

test('a documents-only payload is something to add', () => {
  assert.doesNotThrow(() => validateExtension(contract(), { documents: [{ id: 'expense-receipt', entity: 'Expense', label: '支出凭证', kind: 'receipt', fields: [{ label: '金额', field: 'amount' }] }] }));
  assert.doesNotThrow(() => validateExtension(contract(), { reports: [{ id: 'monthly', label: '月报', roles: ['owner'], sources: [{ key: 'spent', entity: 'Expense', field: 'amount', dateField: 'spentOn' }], columns: [{ key: 'spent', label: '支出' }] }] }));
});

test('a layout naming an unknown entity or an existing id is refused, not written', () => {
  const dup = said(() => validateExtension(contract(), { documents: [{ id: 'old', entity: 'Nope', kind: 'receipt', fields: [] }] }));
  assert.match(dup, /already exists/u);
  assert.match(dup, /names entity Nope/u);
  const ghost = said(() => validateExtension(contract(), { reports: [{ id: 'monthly', label: '月报', sources: [{ key: 'spent', entity: 'Ghost', field: 'amount', dateField: 'spentOn' }], columns: [] }] }));
  assert.match(ghost, /names entity Ghost/u);
});

test('an empty payload is still refused, and the refusal now names layouts', () => {
  assert.match(said(() => validateExtension(contract(), {})), /nothing to add: .*document, report/u);
});
