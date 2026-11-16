// The landing hero's choice of record, run rather than read.
//
// This suite exists because the first version of the rule passed review and was wrong.
// It ordered by id, reasoning that a seeded `initial-coffeebean-1` sorts ahead of the
// `randomUUID()` a create writes. Uuids are lowercase hex and `'a' < 'i'`, so in fact
// every uuid sorts *before* `initial-` and the rule picked the newly created record
// every time — the precise failure it was written to prevent. A fixture using a uuid
// starting `j` or later would have shown green.
//
// So the negative cases below are not filler. Each one is a uuid whose first character
// beats `i`, which is 15 of the 16 hex digits.

import assert from 'node:assert/strict';
import test from 'node:test';

const CAN_LOAD_TS = process.features.typescript === 'strip';
const mod = CAN_LOAD_TS ? await import('../template-fragment/structures/hero-record.ts') : {};
const skip = CAN_LOAD_TS ? false : `node ${process.versions.node} cannot load .ts without a flag`;

// The seed batch as a real product ships it: one transaction, so one timestamp on all
// three rows. Taken from a generated coffee product's own `manusDomain.list`.
const SEED_AT = 1787881068924;
const seeded = [
  { id: 'initial-coffeebean-1', createdAt: SEED_AT, updatedAt: SEED_AT, heroImage: 'https://img/1.jpg', name: '咖啡豆1号' },
  { id: 'initial-coffeebean-2', createdAt: SEED_AT, updatedAt: SEED_AT, heroImage: 'https://img/2.jpg', name: '咖啡豆2号' },
  { id: 'initial-coffeebean-3', createdAt: SEED_AT, updatedAt: SEED_AT, heroImage: 'https://img/3.jpg', name: '咖啡豆3号' },
];

// What `repository.list` actually hands the client: `ORDER BY updated_at DESC`, so the
// most recently written row is at index 0. Every fixture below is built through this,
// because a test that feeds the rule an already-favourable order proves nothing.
const asListed = records => [...records].sort((a, b) => b.updatedAt - a.updatedAt);

test('the seed batch resolves to its first row despite one shared timestamp', { skip }, () => {
  assert.equal(mod.representative(asListed(seeded)).id, 'initial-coffeebean-1');
  // Order-independent: the same answer from every permutation, not just the listed one.
  for (const permutation of [[2, 0, 1], [1, 2, 0], [2, 1, 0], [0, 2, 1]]) {
    assert.equal(mod.representative(permutation.map(i => seeded[i])).id, 'initial-coffeebean-1');
  }
});

// The negative cases. Fifteen of the sixteen hex digits sort before `i`, so an id-ordered
// rule loses to almost any uuid; these are the ones it loses to.
for (const uuid of [
  '0abc1234-4c63-4482-aee3-4cfa44da86b7',   // digit
  '3e2df68a-d4e9-44bd-b7c7-3d7161df9589',
  '9fffffff-ffff-4fff-bfff-ffffffffffff',
  'a1b2c3d4-4c63-4482-aee3-4cfa44da86b7',   // letter, still below 'i'
  'c9154146-d4e9-44bd-b7c7-7d3161df9589',   // a real one, from the polluted database
  'f0000000-0000-4000-8000-000000000000',
]) {
  test(`a record created later never wins, even as ${uuid.slice(0, 8)}…`, { skip }, () => {
    const created = {
      id: uuid,
      createdAt: SEED_AT + 180_000,
      updatedAt: SEED_AT + 180_000,
      heroImage: 'data:image/png;base64,QA',
      name: 'QA-CoffeeBean-3',
    };
    assert.ok(String(uuid) < 'initial-', 'fixture must actually sort before the seed ids');
    const listed = asListed([...seeded, created]);
    assert.equal(listed[0].id, uuid, 'precondition: the API really does list it first');
    assert.equal(mod.representative(listed).id, 'initial-coffeebean-1');
    assert.equal(mod.heroRecordOf(listed, 'heroImage').name, '咖啡豆1号');
  });
}

test('an edit to a seeded record does not move the hero either', { skip }, () => {
  // No new row at all — just a touch, which is what `updated_at DESC` reacts to and
  // `createdAt` does not.
  const edited = seeded.map(record => (record.id === 'initial-coffeebean-3'
    ? { ...record, updatedAt: SEED_AT + 900_000, name: '咖啡豆3号（改）' }
    : record));
  assert.equal(asListed(edited)[0].id, 'initial-coffeebean-3');
  assert.equal(mod.representative(asListed(edited)).id, 'initial-coffeebean-1');
});

test('a record with no createdAt sorts last rather than first', { skip }, () => {
  const unknown = { id: '0000-unknown', updatedAt: SEED_AT + 1, heroImage: 'https://img/x.jpg' };
  assert.equal(mod.representative(asListed([...seeded, unknown])).id, 'initial-coffeebean-1');
  // And with nothing else to compare against it is still chosen, rather than nothing.
  assert.equal(mod.representative([unknown]).id, '0000-unknown');
});

test('with no createdAt anywhere the pick is deterministic, not positional', { skip }, () => {
  const bare = seeded.map(({ id, heroImage }) => ({ id, heroImage }));
  assert.equal(mod.representative(bare).id, 'initial-coffeebean-1');
  assert.equal(mod.representative([...bare].reverse()).id, 'initial-coffeebean-1');
});

// The second half of the bug: the picture and the pills beside it choosing separately.
test('the picture and its facts resolve to one record', { skip }, () => {
  // The oldest row has no photograph, so "oldest" and "has a picture" disagree.
  const mixed = asListed([
    { ...seeded[0], heroImage: '' },
    seeded[1],
    seeded[2],
  ]);
  const forThePicture = mod.heroRecordOf(mixed, 'heroImage');
  const forTheFacts = mod.heroRecordOf(mixed, 'heroImage');
  assert.equal(forThePicture.id, 'initial-coffeebean-2', 'having a photograph wins over being oldest');
  assert.equal(forTheFacts.id, forThePicture.id);
  // The unfiltered rule is what the pills used to call, and it is what diverged.
  assert.notEqual(mod.representative(mixed).id, forThePicture.id);
});

test('whitespace is not a photograph', { skip }, () => {
  const blank = asListed(seeded.map((record, index) => ({ ...record, heroImage: index === 0 ? '   ' : record.heroImage })));
  assert.equal(mod.heroRecordOf(blank, 'heroImage').id, 'initial-coffeebean-2');
});

test('no photographs anywhere falls back to every record, not to none', { skip }, () => {
  const none = seeded.map(record => ({ ...record, heroImage: '' }));
  assert.equal(mod.heroRecordOf(none, 'heroImage').id, 'initial-coffeebean-1');
  assert.equal(mod.heroRecordOf(none, null).id, 'initial-coffeebean-1');
});

test('an empty or absent list is null rather than a throw', { skip }, () => {
  assert.equal(mod.representative([]), null);
  assert.equal(mod.representative(undefined), null);
  assert.equal(mod.heroRecordOf([], 'heroImage'), null);
});

test('the input array is not mutated', { skip }, () => {
  const listed = asListed([...seeded]);
  const before = listed.map(record => record.id);
  mod.representative(listed);
  mod.heroRecordOf(listed, 'heroImage');
  assert.deepEqual(listed.map(record => record.id), before);
});

test('hero facts retain readable scalar content without printing media payloads', { skip }, () => {
  const fields = [
    { name: 'name', type: 'text' }, { name: 'proof', type: 'file' },
    { name: 'photo', type: 'image' }, { name: 'demo', type: 'video' },
    { name: 'website', type: 'url' }, { name: 'body', type: 'richText' },
    { name: 'note', type: 'text' }, { name: 'count', type: 'number' },
    { name: 'active', type: 'boolean' }, { name: 'legacy' }, { name: 'object' },
  ];
  const record = {
    name: 'A real record', proof: 'data:text/plain;base64,dGVzdA==',
    photo: 'data:image/png;base64,AA==', demo: '/demo.mp4', website: 'https://example.test',
    body: '<p>Formatted content</p>', note: 'Keep the actual question', count: 0, active: false,
    legacy: '  DATA:text/plain;base64,dGVzdA==', object: { file: 'x' },
  };
  assert.deepEqual(mod.heroTextFields(fields, record).map(field => field.name), ['name', 'note', 'count', 'active']);
  assert.deepEqual(mod.heroTextFields([{ name: 'legacy' }], { legacy: 'blob:https://example.test/id' }), []);
  assert.equal(record.proof, 'data:text/plain;base64,dGVzdA==', 'display selection must not mutate stored content');
});
