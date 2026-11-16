import assert from 'node:assert/strict';
import test from 'node:test';

import {
  reconcileFixtureUniqueness,
  uniqueConstraintsFor,
  uniqueKey,
} from '../scripts/fixture-unique-coherence.mjs';

// The shape a real contract carries. Taken verbatim from a delivered app's
// `industry/final-app-definition.json`: `app.rules.validation['finance-voucher-unique']`.
const voucherRule = {
  type: 'validation',
  entity: 'FinanceEntry',
  effect: { unique: ['voucherNo', 'tenant'], message: '同一租户下凭证号不能重复' },
};

const fieldsFor = names => names.map(name => (typeof name === 'string' ? { name } : name));

test('the key mirrors the runtime: an empty component makes the row uncomparable', () => {
  // `record-invariants.ts` returns null for a missing component, so two rows that both
  // leave the column blank are not duplicates. A stricter key here would repair rows the
  // runtime never refuses.
  assert.equal(uniqueKey(['a', 'b'], { a: 'x', b: '' }), null);
  assert.equal(uniqueKey(['a', 'b'], { a: 'x', b: null }), null);
  assert.equal(uniqueKey(['a', 'b'], { a: 'x' }), null);
  assert.equal(uniqueKey(['a', 'b'], { a: 'x', b: 'y' }), 'x y');
  assert.equal(uniqueKey(['a'], { a: 3 }), '3');
});

test('an empty-valued combination is never reported and never repaired', () => {
  const entries = [{
    entity: 'FinanceEntry',
    identityField: 'voucherNo',
    stateField: null,
    records: [{ voucherNo: 'V-1', tenant: '' }, { voucherNo: 'V-2', tenant: '' }],
  }];
  const result = reconcileFixtureUniqueness(
    entries, new Map([['FinanceEntry', fieldsFor(['voucherNo', 'tenant'])]]), [voucherRule],
  );
  assert.deepEqual(result, { changed: 0, unresolved: [] });
});

test('only `effect.unique` rules with real column names are admitted', () => {
  const rules = [
    voucherRule,
    { type: 'validation', entity: 'FinanceEntry', effect: { unique: [] } },
    { type: 'validation', entity: 'FinanceEntry', effect: { unique: ['ok', 7] } },
    { type: 'validation', entity: 'FinanceEntry', effect: { related: [{ via: 'x' }] } },
    { type: 'validation', entity: 'Other', effect: { unique: ['a'] } },
  ];
  assert.deepEqual(uniqueConstraintsFor('FinanceEntry', rules), [['voucherNo', 'tenant']]);
  assert.deepEqual(uniqueConstraintsFor('Nobody', rules), []);
});

test('a rotated pool that repeats a combination is repaired, not shipped', () => {
  // The measured defect: a generator rotating two columns in lockstep. Three tenants and
  // three voucher numbers produce three distinct pairs, then repeat them — every row after
  // the third is a duplicate the runtime refuses to write again.
  const records = [];
  for (let i = 0; i < 6; i += 1) {
    records.push({ id: `r${i}`, voucherNo: `V-${i % 3}`, tenant: `T-${i % 3}` });
  }
  const entries = [{ entity: 'FinanceEntry', identityField: 'id', stateField: null, records }];
  const result = reconcileFixtureUniqueness(
    entries, new Map([['FinanceEntry', fieldsFor(['id', 'voucherNo', 'tenant'])]]), [voucherRule],
  );

  assert.deepEqual(result.unresolved, []);
  assert.ok(result.changed > 0, 'the collision has to be repaired, not merely counted');
  const keys = records.map(record => uniqueKey(['voucherNo', 'tenant'], record));
  assert.equal(new Set(keys).size, records.length, `still duplicated: ${keys.join(' | ')}`);
  // The repair stays inside the values this product already uses.
  assert.ok(records.every(record => /^V-[012]$/u.test(record.voucherNo) && /^T-[012]$/u.test(record.tenant)));
});

test('the identity, state and relation columns are never repaired', () => {
  const records = [
    { code: 'C-1', stage: 'open', owner: 'u1', note: 'a' },
    { code: 'C-1', stage: 'open', owner: 'u1', note: 'b' },
  ];
  const entries = [{ entity: 'Case', identityField: 'code', stateField: 'stage', records }];
  const fields = new Map([['Case', [
    { name: 'code' }, { name: 'stage' }, { name: 'owner', relationEntity: 'User' }, { name: 'note' },
  ]]]);
  const rule = { type: 'validation', entity: 'Case', effect: { unique: ['code', 'stage', 'owner'] } };

  const result = reconcileFixtureUniqueness(entries, fields, [rule]);

  // Every column in the combination is off limits, so there is no repair to make and the
  // row has to be reported rather than quietly rewritten.
  assert.equal(result.changed, 0);
  assert.equal(result.unresolved.length, 1);
  assert.deepEqual(records[0], { code: 'C-1', stage: 'open', owner: 'u1', note: 'a' });
  assert.deepEqual(records[1], { code: 'C-1', stage: 'open', owner: 'u1', note: 'b' });
});

test('a column frozen at a placeholder is named as such, not blamed on the record count', () => {
  // The measured shape: `Cliente.cnpj` = "待补充" on all 12 rows. Telling this caller to seed
  // fewer records would send them to fix the count when the column never carried data.
  const records = Array.from({ length: 4 }, (unused, i) => ({ id: `c${i}`, cnpj: '待补充' }));
  const entries = [{ entity: 'Cliente', identityField: 'id', stateField: null, records }];
  const rule = { type: 'validation', entity: 'Cliente', effect: { unique: ['cnpj'] } };

  const { unresolved } = reconcileFixtureUniqueness(
    entries, new Map([['Cliente', fieldsFor(['id', 'cnpj'])]]), [rule],
  );

  assert.equal(unresolved.length, records.length - 1);
  assert.match(unresolved[0], /Cliente:c1/u);
  assert.match(unresolved[0], /cnpj holds "待补充" on every row/u);
  assert.doesNotMatch(unresolved[0], /seed fewer records/u);
});

test('a real shortage names the supply and asks for fewer rows or a wider vocabulary', () => {
  // Both columns carry real data — two values each, so four combinations — and there are
  // five rows. No repair can seat the fifth, and the shortage is the count, not the column.
  const records = [
    { id: 'a', region: 'north', shift: 'am' }, { id: 'b', region: 'south', shift: 'am' },
    { id: 'c', region: 'north', shift: 'pm' }, { id: 'd', region: 'south', shift: 'pm' },
    { id: 'e', region: 'north', shift: 'am' },
  ];
  const entries = [{ entity: 'Depot', identityField: 'id', stateField: null, records }];
  const rule = { type: 'validation', entity: 'Depot', effect: { unique: ['region', 'shift'] } };

  const { unresolved } = reconcileFixtureUniqueness(
    entries, new Map([['Depot', fieldsFor(['id', 'region', 'shift'])]]), [rule],
  );

  assert.equal(unresolved.length, 1);
  assert.match(unresolved[0], /Depot:e/u);
  assert.match(unresolved[0], /region×2, shift×2/u, 'the message must name the supply that ran out');
  assert.match(unresolved[0], /seed fewer records/u);
});

test('a repair for one constraint does not move the row onto another', () => {
  const records = [
    { id: 'r0', a: 'a0', b: 'b0', c: 'c0' },
    { id: 'r1', a: 'a1', b: 'b1', c: 'c1' },
    // Collides with r0 on (a,b). Swapping `a` to 'a1' would clear (a,b) and collide on (a,c).
    { id: 'r2', a: 'a0', b: 'b0', c: 'c1' },
  ];
  const entries = [{ entity: 'Row', identityField: 'id', stateField: null, records }];
  const rules = [
    { type: 'validation', entity: 'Row', effect: { unique: ['a', 'b'] } },
    { type: 'validation', entity: 'Row', effect: { unique: ['a', 'c'] } },
  ];

  const { unresolved } = reconcileFixtureUniqueness(
    entries, new Map([['Row', fieldsFor(['id', 'a', 'b', 'c'])]]), rules,
  );

  assert.deepEqual(unresolved, []);
  for (const fields of [['a', 'b'], ['a', 'c']]) {
    const keys = records.map(record => uniqueKey(fields, record));
    assert.equal(new Set(keys).size, records.length, `${fields.join('+')} still duplicated`);
  }
});

test('entities with no unique rule are left exactly as they were', () => {
  const records = [{ id: 'a', v: '1' }, { id: 'b', v: '1' }];
  const before = JSON.stringify(records);
  const entries = [{ entity: 'Plain', identityField: 'id', stateField: null, records }];
  const result = reconcileFixtureUniqueness(entries, new Map([['Plain', fieldsFor(['id', 'v'])]]), []);
  assert.deepEqual(result, { changed: 0, unresolved: [] });
  assert.equal(JSON.stringify(records), before);
});
