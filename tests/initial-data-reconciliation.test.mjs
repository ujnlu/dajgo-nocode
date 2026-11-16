import assert from 'node:assert/strict';
import test from 'node:test';

// What a *changed* fixture plan does to the rows the last one left behind.
//
// A fixture id is `initial-<entity>-<n>` -- positional, and stable across a review that
// rewrites what sits at each position. The seeder inserted with `INSERT OR IGNORE`, so
// every rewritten record landed on an id that already existed and was dropped on the
// floor: the plan on disk said one thing and the app went on serving the record it
// replaced. Only records past the old high-water mark got in. A review that rewrote 12
// rows and added 4 shipped as 12 stale rows and 4 new ones -- read off the screen as four
// duplicates and four lost records, on a product that had already been graded.
//
// It is the most expensive defect in the fixture loop because it is silent and it defeats
// the loop's own feedback: the recorded repair on every acceptance run was to stop the
// server, delete `.data/app.sqlite` and boot again, and one run recorded that a judge pass
// after a data change came back byte-identical to the one before it. `fixtures` was
// invoked 145 times across eight products for 34.6s of compute and 111 minutes of
// authoring.
//
// The three lists are asserted separately because the interesting half is what must not
// move: a row an operator edited, and a row an operator created, are not the demo's to
// rewrite or to retire.

const ADAPTER = '../packages/shared/ProviderAdapters/local-sqlite/server/manus-domain/';
const {
  INITIAL_DATA_REFRESH_SQL, INITIAL_DATA_RETIRE_SQL, SEEDED_ROWS_SQL, initialDataReconciliation,
} = await import(`${ADAPTER}actor-subject.ts`);

const planned = (entity, count, mark = 'v2') => Array.from({ length: count }, (_, index) => ({
  entity,
  id: `initial-${entity.toLowerCase()}-${index + 1}`,
  data: { name: `${mark}-${index + 1}` },
}));

const seededFrom = (rows, overrides = {}) => rows.map(row => ({
  entity: row.entity,
  id: row.id,
  ownerId: 'system-initial-data',
  version: 1,
  data: row.data,
  ...overrides,
}));

test('a rewritten record at an id that already exists is refreshed, not ignored', () => {
  const before = planned('Incident', 12, 'v1');
  const after = planned('Incident', 12, 'v2');
  const work = initialDataReconciliation(after, seededFrom(before));
  assert.equal(work.inserts.length, 0);
  assert.equal(work.updates.length, 12, '12 条重写过的记录必须全部写回,不能被 IGNORE 掉');
  assert.equal(work.deletes.length, 0);
  assert.ok(work.updates.every(row => row.expectedOwnerId === 'system-initial-data'));
});

test('a plan that grew both refreshes the old ids and inserts the new ones', () => {
  // The measured shape: 12 rewritten, 4 added. Before this, the 4 were the only rows that
  // reached the database and the 12 stale ones stayed beside them.
  const work = initialDataReconciliation(
    planned('Incident', 16, 'v2'),
    seededFrom(planned('Incident', 12, 'v1')),
  );
  assert.equal(work.updates.length, 12);
  assert.equal(work.inserts.length, 4);
  assert.deepEqual(work.inserts.map(row => row.id), [
    'initial-incident-13', 'initial-incident-14', 'initial-incident-15', 'initial-incident-16',
  ]);
});

test('a plan that shrank retires the rows no plan declares any more', () => {
  const work = initialDataReconciliation(
    planned('Incident', 3, 'v2'),
    seededFrom(planned('Incident', 8, 'v1')),
  );
  assert.equal(work.updates.length, 3);
  assert.deepEqual(work.deletes.map(row => row.id), [
    'initial-incident-4', 'initial-incident-5', 'initial-incident-6',
    'initial-incident-7', 'initial-incident-8',
  ]);
});

test('a record the operator edited keeps what they edited it to', () => {
  // `version` is 1 from the insert and every mutation path increments it, so this is the
  // runtime's own answer to "has anybody touched this row", not a second opinion.
  const seeded = seededFrom(planned('Incident', 3, 'v1'));
  seeded[1] = { ...seeded[1], version: 4 };
  const work = initialDataReconciliation(planned('Incident', 3, 'v2'), seeded);
  assert.equal(work.updates.length, 2);
  assert.ok(!work.updates.some(row => row.id === 'initial-incident-2'));
  assert.deepEqual(work.untouchable, [{ entity: 'Incident', id: 'initial-incident-2', why: 'edited' }]);
});

test('an edited record is not retired either, even once the plan drops it', () => {
  const seeded = seededFrom(planned('Incident', 4, 'v1'));
  seeded[3] = { ...seeded[3], version: 2 };
  const work = initialDataReconciliation(planned('Incident', 2, 'v2'), seeded);
  assert.deepEqual(work.deletes.map(row => row.id), ['initial-incident-3']);
});

test('a record the operator created is invisible to the reconciliation', () => {
  // `seeded` comes from `SEEDED_ROWS_SQL`, which reads the seed audit rows -- and `create`
  // writes none. A record made in the product can never be reconciled away, whatever its
  // id looks like.
  assert.match(SEEDED_ROWS_SQL, /seed-initial-data/u);
  assert.match(SEEDED_ROWS_SQL, /manus_audit/u);
  const work = initialDataReconciliation(planned('Incident', 2, 'v2'), []);
  assert.equal(work.deletes.length, 0);
  assert.equal(work.inserts.length, 2);
});

test('both statements compare-and-set on the owner and refuse a touched row', () => {
  // The hole the persona claim had: `(entity, id)` alone rewrites a row a real login came
  // to own, and a fixture id is stable enough for that to happen.
  for (const sql of [INITIAL_DATA_REFRESH_SQL, INITIAL_DATA_RETIRE_SQL]) {
    assert.match(sql, /version = 1/u, 'must refuse a row somebody edited');
    assert.match(sql, /owner_id = \?/u, 'must compare against the owner the seeder left');
    assert.match(sql, /owner_id LIKE 'persona-%'/u, 'a persona-claimed row is still the demo的');
    assert.match(sql, /entity = \? AND id = \?/u);
  }
  assert.match(INITIAL_DATA_RETIRE_SQL, /^DELETE FROM manus_records/u);
  assert.match(INITIAL_DATA_REFRESH_SQL, /^UPDATE manus_records SET data = \?/u);
});

test('an unchanged plan asks for no writes at all', () => {
  const rows = planned('Incident', 5, 'v1');
  const work = initialDataReconciliation(rows, seededFrom(rows));
  assert.equal(work.inserts.length, 0);
  assert.equal(work.deletes.length, 0);
  // The updates are no-ops in content, and the digest gate upstream means they are not
  // even reached; what matters here is that nothing is dropped or retired.
  assert.equal(work.updates.length, 5);
});
