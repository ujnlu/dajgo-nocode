import test from 'node:test';
import assert from 'node:assert/strict';
import { mkdir, writeFile } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import path from 'node:path';
import { seedPlanState } from '../scripts/preview.mjs';
import { scratchDir } from './paths.mjs';

// `preview` now runs before `fixtures`, not only before `verify`: it reads neither the static
// gates' output nor the seed plan, so ordering it after either was sequence rather than
// dependency. One delivery measured `scaffold` finishing at 08:51:53 and the URL arriving at
// 08:57:55 — 6m02s of *optional* fixture review standing between working code and an address
// somebody could open.
//
// The price of that move is that the first minute of the URL serves a product with no rows,
// and a page whose every list is empty looks exactly like a page whose queries are broken.
// So the command has to say which of the two it is handing over. Asserted here rather than by
// reading the wording in SKILL.md, for the same reason the gate-status suite gives: the
// sentence a run repeats is only true if this function can tell the states apart, and a text
// assertion would pass on a function that always answered `seeded`.
const appRoot = async ({ plan, provider } = {}) => {
  const root = await scratchDir('nocode-seedstate-');
  await mkdir(path.join(root, 'industry'), { recursive: true });
  await mkdir(path.join(root, '.manus'), { recursive: true });
  if (plan !== undefined) {
    await writeFile(path.join(root, 'industry/fixture-plan.json'), JSON.stringify(plan));
  }
  if (provider) {
    await writeFile(path.join(root, '.manus/provider-manifest.json'), JSON.stringify({ provider }));
  }
  return root;
};

test('a URL handed over before any seeding says the pages are empty on purpose', async () => {
  const state = await seedPlanState(await appRoot());
  assert.equal(state.seeded, false);
  assert.match(state.note, /no records|empty state/u, 'the note is what the run repeats to the person');
  assert.match(state.note, /fixtures/u, 'and it names the command that fills them');
  assert.match(state.note, /without a restart/u, 'so nobody stops the server they just started');
});

// The case a file check alone gets wrong: the plan exists, and the app's seeder throws all of
// it away. `buildDemoFixtures` abandons a plan carrying `pending` wholesale and falls back to
// bootstrap seeds — same predicate `reconcileSeeds` applies.
test('a plan still carrying `pending` is not rows, and the entities are named', async () => {
  const root = await appRoot({
    plan: { entities: [{ entity: 'Order', mode: 'initial-data' }, { entity: 'Invoice', mode: 'pending' }] },
  });
  const state = await seedPlanState(root);
  assert.equal(state.seeded, false);
  assert.match(state.note, /Invoice/u);
  assert.doesNotMatch(state.note, /Order/u, 'a settled entity is not what is being reported');
});

test('a settled plan claims rows and says nothing else', async () => {
  const root = await appRoot({ plan: { entities: [{ entity: 'Order', mode: 'initial-data' }] } });
  assert.deepEqual(await seedPlanState(root), { seeded: true });
});

// Three different databases, three different sentences. Telling a platform-provider product
// "nothing has been seeded yet" would be the third wrong one this repo has paid for.
test('the platform provider gets no claim in either direction', async () => {
  const root = await appRoot({ provider: 'supabase-postgres' });
  const state = await seedPlanState(root);
  assert.equal(state.seeded, null);
  assert.notEqual(state.seeded, true);
  assert.match(state.note, /platform-database\.sql/u);
});

test('an unreadable plan is not laundered into seeded rows', async () => {
  const root = await scratchDir('nocode-seedstate-bad-');
  await mkdir(path.join(root, 'industry'), { recursive: true });
  await writeFile(path.join(root, 'industry/fixture-plan.json'), '{ not json');
  assert.equal((await seedPlanState(root)).seeded, false);
  assert.equal((await seedPlanState(path.join(tmpdir(), 'nocode-seedstate-absent'))).seeded, false);
});
