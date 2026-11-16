import assert from 'node:assert/strict';
import test from 'node:test';

// A relationship's key is what a fixture review's coverage is filed under, and it used to
// be the relationship's *position* in the rendered list: `${source}-${target}-${index+1}`.
// Declaring one new relationship therefore renumbered every key after it, and the carry
// forward between rounds is by key -- so the links came back as
// `needs at least one coverage link`, naming links their author had written correctly.
//
// Measured over the eight acceptance products, by inserting one relationship at the front
// of each definition and counting the keys that stop resolving: **103 of 105 links lost
// under the old scheme, 0 under this one.** One run recorded the shape from the other end:
// adding `Receipt.vendor` to a 34-relationship product produced 12 coverage failures and
// was repaired with a hand-written script that rebuilt the indices.

const GOVERNANCE = '../../shared/scripts/generation-governance.mjs';
const { createFixturePlan } = await import(GOVERNANCE);
const { relationshipIndex } = await import('../scripts/fixtures.mjs');

const definition = (relationships) => ({
  app: {
    entities: [{ name: 'Receipt', fields: [] }, { name: 'Vendor', fields: [] }, { name: 'Budget', fields: [] }],
    views: [
      { id: 'receipts', entity: 'Receipt' }, { id: 'vendors', entity: 'Vendor' },
      { id: 'budgets', entity: 'Budget' },
    ],
    relationships,
  },
});

const RELATIONSHIPS = [
  { sourceEntity: 'Receipt', sourceField: 'budget', targetEntity: 'Budget' },
  { sourceEntity: 'Budget', sourceField: 'owner', targetEntity: 'Vendor' },
];

const keysOf = (relationships) => createFixturePlan(definition(relationships)).relationships.map(r => r.key);

test('inserting a relationship leaves every other key where it was', () => {
  const before = keysOf(RELATIONSHIPS);
  const after = keysOf([
    { sourceEntity: 'Receipt', sourceField: 'vendor', targetEntity: 'Vendor' },
    ...RELATIONSHIPS,
  ]);
  for (const key of before) {
    assert.ok(after.includes(key), `插入一条关系后 ${key} 不再解析,它承载的 coverage 会整条丢掉`);
  }
  assert.equal(after.length, before.length + 1);
});

test('removing a relationship leaves every surviving key where it was', () => {
  const before = keysOf(RELATIONSHIPS);
  const after = keysOf(RELATIONSHIPS.slice(1));
  assert.deepEqual(after, before.slice(1));
});

test('a key carries the relationship’s own shape, not a number', () => {
  assert.deepEqual(keysOf(RELATIONSHIPS), ['Receipt-budget-Budget', 'Budget-owner-Vendor']);
});

test('an author-declared id still wins', () => {
  const keys = keysOf([{ ...RELATIONSHIPS[0], id: 'receipt-belongs-to-budget' }, RELATIONSHIPS[1]]);
  assert.equal(keys[0], 'receipt-belongs-to-budget');
});

test('two relationships sharing a shape get an ordinal, and only they do', () => {
  const keys = keysOf([
    RELATIONSHIPS[0],
    { sourceEntity: 'Receipt', sourceField: 'budget', targetEntity: 'Budget' },
    RELATIONSHIPS[1],
  ]);
  assert.deepEqual(keys, ['Receipt-budget-Budget', 'Receipt-budget-Budget-2', 'Budget-owner-Vendor']);
});

test('coverage written under the old positional key still resolves', () => {
  // The plans already on disk. Without this, the format change would itself drop every
  // carried link once -- the defect it exists to remove.
  const find = relationshipIndex([
    { key: 'Receipt-Budget-1', sourceEntity: 'Receipt', sourceField: 'budget', targetEntity: 'Budget', coverage: [{ sourceRecordId: 'r1', targetRecordId: 'b1' }] },
  ]);
  const carried = find({ key: 'Receipt-budget-Budget', sourceEntity: 'Receipt', sourceField: 'budget', targetEntity: 'Budget' });
  assert.equal(carried?.coverage?.length, 1);
});

test('the shape fallback declines when it would be a guess', () => {
  // Two entries share a shape, so a key that misses cannot be resolved to either without
  // guessing -- and a wrong link reads as coverage that was never demonstrated.
  const find = relationshipIndex([
    { key: 'A-B-1', sourceEntity: 'A', sourceField: 'b', targetEntity: 'B', coverage: [1] },
    { key: 'A-B-2', sourceEntity: 'A', sourceField: 'b', targetEntity: 'B', coverage: [2] },
  ]);
  assert.equal(find({ key: 'A-b-B', sourceEntity: 'A', sourceField: 'b', targetEntity: 'B' }), undefined);
  // An exact key still resolves.
  assert.equal(find({ key: 'A-B-2' })?.coverage?.[0], 2);
});

test('the shape fallback never crosses a relationship whose ends differ', () => {
  const find = relationshipIndex([
    { key: 'A-B-1', sourceEntity: 'A', sourceField: 'b', targetEntity: 'B', coverage: [1] },
  ]);
  assert.equal(find({ key: 'nope', sourceEntity: 'A', sourceField: 'c', targetEntity: 'B' }), undefined);
  assert.equal(find({ key: 'nope', sourceEntity: 'A', sourceField: 'b', targetEntity: 'C' }), undefined);
});
