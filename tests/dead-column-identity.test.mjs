import assert from 'node:assert/strict';
import test from 'node:test';
import { mkdir, mkdtemp, readFile, readdir, writeFile } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import path from 'node:path';

import { fixtureIntegrityGate } from '../packages/forge/scripts/fixture-integrity.mjs';
import {
  identifyingColumn,
  projectedColumns,
  providerDeadColumnProjection,
  providerStripsField,
} from '../packages/shared/scripts/surface-projection.mjs';

// `dead-column.test.mjs` establishes the finding and its repair: narrow the surface in
// `industry/surface-projection.json`. This is about the surface where that repair does
// not exist.
//
// A generated household-expense product declared `{ id: 'forgot-password', columns:
// ['email'] }`. `email` is stripped on the way into the database, so the gate reported
// it — and the repair it named could not be carried out on any file the run was allowed
// to write. `projectedColumns` re-adds the column a surface is identified by to every
// narrowing that leaves it out, and `providerDeadColumnProjection` refuses to write it
// away at all. The run narrowed the surface (ignored), narrowed it to another field
// (ignored, the field is not declared), then hand-edited the compiled contract, broke
// `client/src/contract.ts` for two further gates, and looped on the next View with the
// same shape until the harness killed it.

const PACKS = path.join(import.meta.dirname, '../packages/shared/IndustryPacks');

const ENTITY = {
  name: 'User',
  label: '用户',
  primaryField: 'displayName',
  fields: [
    { name: 'displayName', label: '显示名称', type: 'text' },
    { name: 'email', label: '邮箱', type: 'email' },
    { name: 'phone', label: '手机号', type: 'phone' },
    { name: 'role', label: '角色', type: 'text' },
  ],
};

const RECORDS = [
  { displayName: '钟宝川', role: 'Owner' },
  { displayName: '苏知夏', role: 'Member' },
];

async function app(views, { projection = null } = {}) {
  const root = await mkdtemp(path.join(tmpdir(), 'forge-identity-column-'));
  await mkdir(path.join(root, 'industry'), { recursive: true });
  await writeFile(path.join(root, 'industry/final-app-definition.json'),
    JSON.stringify({ app: { entities: [ENTITY], views } }));
  await writeFile(path.join(root, 'industry/fixture-plan.json'), JSON.stringify({
    entities: [{ entity: 'User', identityField: 'displayName', mode: 'initial-data', records: RECORDS }],
  }));
  if (projection) {
    await writeFile(path.join(root, 'industry/surface-projection.json'), JSON.stringify(projection));
  }
  return root;
}

const dead = result => (result.problems ?? []).filter(p => p.what === 'column the provider never fills');
const noted = result => (result.notes ?? []).filter(p => p.what === 'identifying column the provider never fills');

// Since c561276f a form's `columns` is a field order, not a list projection: the gate's
// own sentence is about rows, and a form has none, so `forgot-password` above is no
// longer foregrounded at all (see the last test). The identity half of the rule still
// stands on a surface that draws rows -- a waitlist keyed by `email` is the example the
// gate's own message reasons from -- so that is where it is exercised.
test('a surface whose only column is stripped is reported and does not fail', async () => {
  const result = await fixtureIntegrityGate(
    await app([{ id: 'waitlist', type: 'EntityList', entity: 'User', columns: ['email'] }]));

  assert.equal(result.status, 'warn');
  assert.deepEqual(dead(result), []);
  assert.equal(noted(result).length, 1);
  // The message has to name a repair that exists. The one it replaced named the
  // projection file, which is the one file that provably cannot carry it.
  const detail = noted(result)[0].detail;
  assert.match(detail, /waitlist/u);
  assert.match(detail, /cannot repair this/u);
  assert.match(detail, /ahead of it on this View/u);
});

test('the repair it names is a repair: a kept column ahead of it clears the gate', async () => {
  // Exactly what the message asks for — and nothing else, no projection file written by
  // hand. The automatic narrowing is what takes `email` away once it is not the identity.
  const views = [{ id: 'waitlist', type: 'EntityList', entity: 'User', columns: ['displayName', 'email'] }];
  const auto = providerDeadColumnProjection({ entities: [ENTITY], views });
  assert.ok(auto, 'the automatic narrowing should now have something to take away');

  const result = await fixtureIntegrityGate(await app(views, { projection: auto }));
  assert.equal(result.status, 'pass');
});

test('a stripped column that is not the identity still fails, with the surface named', async () => {
  const result = await fixtureIntegrityGate(
    await app([{ id: 'members', type: 'EntityList', entity: 'User', columns: ['displayName', 'email'] }]));

  assert.equal(result.status, 'fail');
  assert.equal(dead(result).length, 1);
  assert.match(dead(result)[0].detail, /members/u);
  assert.match(dead(result)[0].detail, /Narrow the surface/u);
  assert.deepEqual(noted(result), []);
});

test('a failure carries the notes beside it rather than dropping them', async () => {
  const result = await fixtureIntegrityGate(await app([
    { id: 'members', type: 'EntityList', entity: 'User', columns: ['displayName', 'email'] },
    { id: 'sms-contacts', type: 'EntityList', entity: 'User', columns: ['phone'] },
  ]));
  assert.equal(result.status, 'fail');
  assert.equal(dead(result).length, 1);
  assert.equal(noted(result).length, 1);
});

// The form this file was written against, kept as what it is now: not a projection.
// A create form declaring `email` is a control waiting to be typed into, and the run
// that looped here was looping on a finding this gate no longer files (c561276f).
test('a form whose only column is stripped is not a dead column, and not a note either', async () => {
  const result = await fixtureIntegrityGate(await app([
    { id: 'forgot-password', type: 'EntityForm', entity: 'User', columns: ['email'] },
    { id: 'sms-reset', type: 'EntityForm', entity: 'User', columns: ['phone'] },
  ]));
  assert.equal(result.status, 'pass');
  assert.deepEqual(dead(result), []);
  assert.deepEqual(noted(result), []);
});

// Which surface a column is reported against, when two of them foreground it. The one
// where something can be done is the useful one; reporting the other leaves a run
// reading advice it cannot take while the actionable surface goes unnamed.
test('a column two surfaces foreground is reported against the one that can narrow it', async () => {
  const result = await fixtureIntegrityGate(await app([
    { id: 'forgot-password', type: 'EntityForm', entity: 'User', columns: ['email'] },
    { id: 'members', type: 'EntityList', entity: 'User', columns: ['displayName', 'email'] },
  ]));
  assert.equal(result.status, 'fail');
  assert.equal(dead(result).length, 1);
  assert.match(dead(result)[0].detail, /members/u);
});

// The calibration. Before this change, every dead-column finding left in the shipped
// corpus after the automatic narrowing was one nobody could act on.
test('no shipped pack is left with a dead-column failure it cannot repair', async () => {
  let packs = 0;
  const stuck = [];
  for (const audience of ['tob', 'toc']) {
    for (const name of await readdir(path.join(PACKS, audience))) {
      const raw = await readFile(path.join(PACKS, audience, name, 'app-definition.json'), 'utf8').catch(() => null);
      if (!raw) continue;
      packs += 1;
      const parsed = JSON.parse(raw);
      const definition = parsed.app ?? parsed;
      const auto = providerDeadColumnProjection(definition);
      const fieldsOf = new Map((definition.entities ?? [])
        .map(entity => [entity.name, new Map((entity.fields ?? []).map(field => [field.name, field]))]));
      for (const view of definition.views ?? []) {
        if (!view?.entity) continue;
        const identity = identifyingColumn(view);
        for (const column of projectedColumns(view, auto)) {
          if (column === identity) continue;
          if (providerStripsField(fieldsOf.get(view.entity)?.get(column))) {
            stuck.push(`${audience}/${name} ${view.id}.${column}`);
          }
        }
      }
    }
  }
  assert.ok(packs > 400, `only ${packs} packs read`);
  assert.deepEqual(stuck, [], 'the automatic narrowing already covers every repairable case');
});
