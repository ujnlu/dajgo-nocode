import assert from 'node:assert/strict';
import test from 'node:test';
import path from 'node:path';
import { readdir, readFile } from 'node:fs/promises';
import { fileURLToPath } from 'node:url';

import {
  createFixturePlan,
  populateOperationalResourceFixtures,
} from '../packages/shared/scripts/generation-governance.mjs';
import {
  echoesIdentityAndLabel, echoesLabel, providerStripsField,
} from '../packages/forge/scripts/fixture-integrity.mjs';

// The rows nobody authors. An operational-resource entity -- the technician roster, the
// bed board, the equipment list -- is seeded deterministically at scaffold time, which is
// why it is `settled` and left out of the authoring request. Nothing downstream ever looks
// at those values again, so whatever this function writes is what ships.
//
// Measured on a field-service product: `Technician` shipped four rows on which `region`,
// `skillSet` and `certification` all read `技师` -- the entity's own label, three times
// across one record -- `phone` held a number the provider strips on the way into the
// database, and `hiredAt` and `certifiedAt` held the same date on every row. The
// utilization board it feeds groups by `region`, so the whole board was one group.
//
// Asserted over the whole pack corpus rather than one contract, because the function is
// the same for all 416 of them and a single fixture would only prove one pack.

const here = path.dirname(fileURLToPath(import.meta.url));
const PACKS = path.join(here, '..', 'packages', 'shared', 'IndustryPacks');

async function operationalResourceSeeds() {
  const seeds = [];
  for (const audience of ['tob', 'toc']) {
    const dir = path.join(PACKS, audience);
    for (const packId of await readdir(dir)) {
      const file = path.join(dir, packId, 'app-definition.json');
      const definition = await readFile(file, 'utf8').then(JSON.parse).catch(() => null);
      if (!definition?.app?.entities?.length) continue;
      const before = createFixturePlan(definition);
      const after = populateOperationalResourceFixtures(before, definition);
      const byName = new Map(definition.app.entities.map(entity => [entity.name, entity]));
      for (let index = 0; index < after.entities.length; index += 1) {
        const entry = after.entities[index];
        if (before.entities[index].mode === entry.mode) continue;
        seeds.push({ pack: `${audience}/${packId}`, entry, entity: byName.get(entry.entity), definition });
      }
    }
  }
  return seeds;
}

const seeds = await operationalResourceSeeds();

test('the corpus really does exercise this path', () => {
  // Without this the four assertions below pass on an empty list.
  assert.ok(seeds.length >= 20, `${seeds.length} operational-resource entities across the corpus`);
  assert.ok(seeds.every(seed => seed.entry.records.length >= 2), 'each is seeded with rows');
});

// The marker a required column carries when the generator has nothing true for it. Two
// columns both holding it are two columns both honestly empty, which is not one business
// fact copied twice — the distinction forge's `fixture-integrity.mjs` draws in the same
// words for its own pairing check, and the one this test was missing. Matched as a prefix
// there and here, so a longer variant reads as the same statement.
//
// Restated rather than imported for the reason the gate restates it: a check that imports
// the generator it judges passes whatever the generator decided.
const UNRESOLVED_MARKERS = ['待补充', 'To be provided'];
const unresolvedMarker = value => UNRESOLVED_MARKERS.some(marker => value.startsWith(marker));

test('no record repeats one value across two of its own columns', () => {
  // 517 duplicate pairs across 47 entities before the fix. A row whose 区域, 技能 and 资质
  // all say 技师 is not a row anyone can read, and the boards that group by those columns
  // collapse into one group.
  const offenders = [];
  for (const { pack, entry } of seeds) {
    for (const record of entry.records) {
      const seen = new Map();
      for (const [field, value] of Object.entries(record)) {
        if (typeof value !== 'string' || value.length === 0) continue;
        if (unresolvedMarker(value)) continue;
        if (seen.has(value)) offenders.push(`${pack} ${entry.entity}: ${seen.get(value)} and ${field} both "${value}"`);
        else seen.set(value, field);
      }
    }
  }
  assert.deepEqual(offenders.slice(0, 10), [], `${offenders.length} duplicate pairs`);
});

test('no seeded value is the field\'s own label wearing a record name', () => {
  // The shape this seeder wrote for every free-text column it could not resolve:
  // `${entityLabel} ${n} · ${label}` — the record's name, a separator, the column heading.
  // Its own note called the tail position safe "since the checks that reject a value for
  // echoing its label test whether the value *starts* with it", and that stopped being
  // true: `echoesLabel` is anchored at both ends now and `echoesIdentityAndLabel` is this
  // shape by definition. Measured on a derived 59-module product, the fixtures gate — the
  // only one that reads records rather than pages — failed the run on 30 cells reading
  // `营销知识资产 1 · 活动主题`, `… · 活动描述`, `… · 知识库分类`.
  //
  // Judged by the gate's own predicates rather than by a regex written here, so the seeder
  // cannot drift back inside whatever this test would have described.
  const offenders = [];
  for (const { pack, entry, entity } of seeds) {
    const labels = new Map((entity.fields ?? []).map(field => [field.name, String(field.label ?? '').trim()]));
    for (const record of entry.records) {
      const identity = record?.[entry.identityField];
      for (const [field, value] of Object.entries(record)) {
        if (typeof value !== 'string' || field === entry.identityField) continue;
        const label = labels.get(field);
        if (!label) continue;
        if (echoesLabel(value, label)) offenders.push(`${pack} ${entry.entity}.${field} = "${value}" (echoes its label)`);
        else if (typeof identity === 'string' && echoesIdentityAndLabel(value, identity, label)) {
          offenders.push(`${pack} ${entry.entity}.${field} = "${value}" (identity + its label)`);
        }
      }
    }
  }
  assert.deepEqual(offenders.slice(0, 10), [], `${offenders.length} values printing their own column heading`);

  // And the predicates do fire on the shape that was shipping, so a green result above is
  // evidence rather than a pair of functions that answer false to everything.
  assert.equal(echoesLabel('营销知识资产 1 · 活动主题', '活动主题'), true);
  assert.equal(echoesIdentityAndLabel('营销知识资产 1 · 活动主题', '营销知识资产 1', '活动主题'), true);
});

test('a column the provider strips is left out rather than filled', () => {
  // `phone`, `email` and anything `sensitive` never reach the database. Writing them here
  // costs a column that renders `–` on every row and a fixture check that reads the plan,
  // sees a value, and passes.
  const offenders = [];
  for (const { pack, entry, entity } of seeds) {
    for (const field of entity.fields ?? []) {
      if (!providerStripsField(field)) continue;
      for (const record of entry.records) {
        if (record[field.name] !== undefined) {
          offenders.push(`${pack} ${entry.entity}.${field.name} (${field.type}) = ${JSON.stringify(record[field.name])}`);
        }
      }
    }
  }
  assert.deepEqual(offenders.slice(0, 10), [], `${offenders.length} provider-stripped columns filled`);
});

test('a column with nothing to put in it is omitted, never written as null', () => {
  // 167 explicit nulls before the fix. `{phone: null}` and `{}` mean the same thing to the
  // provider and different things to every check that counts declared columns.
  const offenders = [];
  for (const { pack, entry } of seeds) {
    for (const record of entry.records) {
      for (const [field, value] of Object.entries(record)) {
        if (value === null || value === undefined) offenders.push(`${pack} ${entry.entity}.${field}`);
      }
    }
  }
  assert.deepEqual(offenders.slice(0, 10), [], `${offenders.length} null-valued keys`);
});

test('two temporal columns on one record hold two different dates', () => {
  // `hiredAt` and `certifiedAt` both read `recordIndex` days from the epoch, so every row
  // said the technician was hired and certified the same day. The offset is the field's
  // position among the entity's own temporal fields, which cannot collide with itself.
  const offenders = [];
  for (const { pack, entry, entity } of seeds) {
    const temporal = (entity.fields ?? [])
      .filter(field => /^(date|datetime|timestamp|createdtime|updatedtime|modifiedtime)$/iu.test(String(field.type ?? '')))
      .map(field => field.name);
    if (temporal.length < 2) continue;
    for (const record of entry.records) {
      const values = temporal.map(name => record[name]).filter(Boolean);
      if (new Set(values).size !== values.length) {
        offenders.push(`${pack} ${entry.entity}: ${JSON.stringify(Object.fromEntries(temporal.map(n => [n, record[n]])))}`);
      }
    }
  }
  assert.deepEqual(offenders.slice(0, 10), [], `${offenders.length} records with colliding dates`);
});

test('a field a View names as its media slot is still filled', () => {
  // The counterweight to the three assertions above: "omit what has nothing to put in it"
  // must not reach a slot the plan validator requires. An image field a View renders as
  // its cover is required even though an image field in general is not.
  for (const { pack, entry, entity, definition } of seeds) {
    const named = new Set();
    for (const view of definition.app?.views ?? []) {
      if (view?.entity !== entry.entity) continue;
      for (const slot of [view.imageField, view.mediaField, view.thumbnailField, view.coverField]) {
        if (typeof slot === 'string' && slot.trim()) named.add(slot.trim());
      }
    }
    for (const field of named) {
      if (!(entity.fields ?? []).some(item => item.name === field)) continue;
      for (const record of entry.records) {
        assert.ok(record[field] !== undefined && record[field] !== null,
          `${pack} ${entry.entity}.${field} is a media slot and must hold a value`);
      }
    }
  }
});
