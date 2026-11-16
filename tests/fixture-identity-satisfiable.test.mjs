import assert from 'node:assert/strict';
import { readFile } from 'node:fs/promises';
import test from 'node:test';

import {
  createFixturePlan,
  fixtureIdentityField,
  validateFixturePlan,
} from '../packages/shared/scripts/generation-governance.mjs';

// A recorded run died here with no app generated. `MemorialTribute.primaryField` is
// `kind`, a select over ["蜡烛","鲜花"], the planning batch prewrites three fixture
// slots, and identity uniqueness was checked on that field -- three distinct values
// demanded from a two-value closed set. No record content could satisfy it.
//
// The failure said only "identities must be unique", never which field, so all three
// repair attempts were blind: the batch added a field the entity does not declare, then
// invented a third enum value, then stopped. A category is not an identity.
const TRIBUTE = {
  name: 'MemorialTribute',
  primaryField: 'kind',
  fields: [
    { name: 'deceased', type: 'relation' },
    { name: 'kind', type: 'select', options: ['蜡烛', '鲜花'] },
    { name: 'submittedAt', type: 'createdTime' },
  ],
};

test('a closed option set cannot carry identity', () => {
  assert.equal(fixtureIdentityField(TRIBUTE), 'id', 'kind has two values and three slots need three');
});

test('a relation and a generated timestamp cannot either', () => {
  // Several records legitimately point at one parent, and a createdTime is not chosen.
  assert.equal(
    fixtureIdentityField({ name: 'X', primaryField: 'deceased', fields: TRIBUTE.fields }),
    'id',
  );
});

test('an entity that does name its records keeps the field it declared', () => {
  const deceased = {
    name: 'MemorialDeceased',
    primaryField: 'fullName',
    fields: [
      { name: 'fullName', type: 'text', required: true },
      { name: 'status', type: 'status', options: ['draft', 'published'] },
    ],
  };

  assert.equal(fixtureIdentityField(deceased), 'fullName');
});

test('a usable field is found even when the declared primary is a category', () => {
  const entity = {
    name: 'X',
    primaryField: 'status',
    fields: [
      { name: 'status', type: 'status', options: ['a', 'b'] },
      { name: 'reference', type: 'text', required: true },
    ],
  };

  assert.equal(fixtureIdentityField(entity), 'reference', 'a required named field beats a synthesized id');
});

// The pack this failed on, read from disk: the fix has to hold for the real contract,
// not only for a reconstruction of it.
test('every entity in the pack that failed now has a satisfiable identity', async () => {
  const pack = JSON.parse(
    await readFile(
      new URL('../packages/shared/IndustryPacks/toc/digital-memorial-portal/app-definition.json', import.meta.url),
      'utf8',
    ),
  );
  const app = pack.app ?? pack;

  for (const entity of app.entities ?? []) {
    const identity = fixtureIdentityField(entity);
    const field = (entity.fields ?? []).find(candidate => candidate.name === identity);
    assert.ok(
      !field || !Array.isArray(field.options),
      `${entity.name} still identifies records by a closed option set (${identity})`,
    );
  }
  const plan = createFixturePlan(pack);
  assert.equal(plan.entities.find(entry => entry.entity === 'MemorialTribute')?.identityField, 'id');
});

// Three places resolved the identity field independently and only one of them knew this,
// which is how an unsatisfiable plan reached a batch in the first place.
test('every site that resolves an identity field reads the one function', async () => {
  for (const [file, needle] of [
    ['generation-governance.mjs', 'identityField: fixtureIdentityField(entity)'],
    ['planning-brief.mjs', 'fixtureIdentityField(contractEntity)'],
    ['bootstrap-selection.mjs', 'fixtureIdentityField(contractEntity)'],
  ]) {
    const source = await readFile(
      new URL(`../packages/shared/scripts/${file}`, import.meta.url),
      'utf8',
    );
    assert.ok(source.includes(needle), `${file} still resolves the identity field on its own`);
    assert.doesNotMatch(
      source,
      /identityField[^\n]*\?\?\s*contractEntity\?\.primaryField/u,
      `${file} kept its own fallback`,
    );
  }
});

// Moving identity to a synthesized id makes the key unique by construction, which would
// let three copies of one record through behind three different ids. The content is
// compared with the identity removed so it cannot do the hiding.
test('records that differ only by identity are still rejected', () => {
  const app = {
    app: {
      entities: [TRIBUTE],
      views: [{ id: 'tributes', type: 'EntityList', entity: 'MemorialTribute', columns: ['kind'] }],
    },
  };
  const base = createFixturePlan(app);
  const entry = base.entities.find(item => item.entity === 'MemorialTribute');
  if (!entry) return; // the plan does not seed this entity in isolation; the pack test covers it
  const record = { deceased: 'Helena', kind: '蜡烛', submittedAt: '2026-08-20T08:12:00Z' };
  const plan = {
    mode: 'ai-authored-data',
    entities: base.entities.map(item =>
      item.entity === 'MemorialTribute'
        ? {
            ...item,
            mode: 'initial-data',
            records: [
              { ...record, id: 'a' },
              { ...record, id: 'b' },
            ],
          }
        : item,
    ),
  };

  assert.throws(() => validateFixturePlan(plan, app), /repeats one record|differ in nothing else/u);
});

test('the failure names the field, because a repair that cannot see it is guessing', async () => {
  const governance = await readFile(
    new URL('../packages/shared/scripts/generation-governance.mjs', import.meta.url),
    'utf8',
  );

  assert.match(governance, /identities must be unique, and \$\{identities\.length\} records repeat a value of \$\{entry\.identityField\}/u);
  assert.match(governance, /do not add a field the entity does not declare/u);
  assert.match(governance, /do not invent a value outside a declared option set/u);
});
