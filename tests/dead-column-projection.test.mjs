import assert from 'node:assert/strict';
import test from 'node:test';
import { mkdir, mkdtemp, readFile, readdir, writeFile } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import path from 'node:path';

import { fixtureIntegrityGate, providerStripsField } from '../packages/forge/scripts/fixture-integrity.mjs';
import { projectContract, surfaceProjectionFor } from '../packages/forge/scripts/open-shell.mjs';
import {
  declaredColumns,
  identifyingColumn,
  projectedColumns,
  providerDeadColumnProjection,
  providerStripsField as stripsUpstream,
} from '../packages/shared/scripts/surface-projection.mjs';

// `dead-column.test.mjs` establishes that a surface foregrounding a stripped column is a
// reported defect, and that narrowing the surface is the repair. This is about who writes
// the narrowing.
//
// Nothing did. `industry/surface-projection.json` is the file the gate's own message sends
// you to, and the only hands that could write it were a model's -- so a pipeline with no
// authoring step could take the advice on no product it ever built. Every one of them
// shipped the empty column, the gate reported it once per run, and the browser pass then
// expected a column the renderer had already stopped drawing.

const PACKS = path.join(import.meta.dirname, '../packages/shared/IndustryPacks');

async function corpus() {
  const packs = [];
  for (const audience of ['tob', 'toc']) {
    for (const name of await readdir(path.join(PACKS, audience))) {
      const file = path.join(PACKS, audience, name, 'app-definition.json');
      const raw = await readFile(file, 'utf8').catch(() => null);
      if (!raw) continue;
      const parsed = JSON.parse(raw);
      packs.push({ id: `${audience}/${name}`, app: parsed.app ?? parsed });
    }
  }
  return packs;
}

const CORPUS = await corpus();

test('the corpus exercises the narrowing', () => {
  assert.ok(CORPUS.length > 400, `only ${CORPUS.length} packs read`);
  const narrowed = CORPUS.filter(pack => providerDeadColumnProjection(pack.app));
  assert.ok(narrowed.length > 50, `only ${narrowed.length} packs narrow anything`);
});

// Three invariants, over every surface the corpus narrows. They are the reason a
// generated projection can be trusted where a written one has to be validated.
test('it only ever takes away a column the provider strips', () => {
  for (const pack of CORPUS) {
    const projection = providerDeadColumnProjection(pack.app);
    if (!projection) continue;
    const views = new Map((pack.app.views ?? []).map(view => [view.id, view]));
    for (const [viewId, entry] of Object.entries(projection.surfaces)) {
      const view = views.get(viewId);
      const fields = new Map(((pack.app.entities ?? [])
        .find(entity => (entity.name ?? entity.id) === view.entity)?.fields ?? [])
        .map(field => [field.name, field]));
      for (const dropped of declaredColumns(view).filter(name => !entry.columns.includes(name))) {
        assert.ok(
          stripsUpstream(fields.get(dropped)),
          `${pack.id} ${viewId} drops ${dropped}, which the provider fills`,
        );
      }
    }
  }
});

test('it never empties a surface and never drops the column it is identified by', () => {
  for (const pack of CORPUS) {
    const projection = providerDeadColumnProjection(pack.app);
    if (!projection) continue;
    const views = new Map((pack.app.views ?? []).map(view => [view.id, view]));
    for (const [viewId, entry] of Object.entries(projection.surfaces)) {
      assert.ok(entry.columns.length > 0, `${pack.id} ${viewId} projects nothing`);
      assert.ok(
        entry.columns.includes(identifyingColumn(views.get(viewId))),
        `${pack.id} ${viewId} drops the column it is identified by`,
      );
      assert.ok(entry.reason.trim().length >= 12, `${pack.id} ${viewId} has no reason of its own`);
    }
  }
});

// The lock's other half. `fixture-integrity` and browser QA both read the file through
// `projectedColumns`, which re-adds an identity a projection narrowed away -- so a
// projection whose round trip is not the identity would leave `@/contract` and the two
// gates holding three different column lists for one table.
test('what it writes is exactly what projectedColumns reads back', () => {
  let checked = 0;
  for (const pack of CORPUS) {
    const projection = providerDeadColumnProjection(pack.app);
    if (!projection) continue;
    for (const view of pack.app.views ?? []) {
      const entry = projection.surfaces[view.id];
      if (!entry) continue;
      assert.deepEqual(projectedColumns(view, projection), entry.columns, `${pack.id} ${view.id}`);
      checked += 1;
    }
  }
  assert.ok(checked > 50, `only ${checked} surfaces round-tripped`);
});

// Counterweight. A narrowing that fired on everything would pass all three invariants
// above by taking every table down to its identity.
test('a surface with nothing to strip is left alone', () => {
  const projection = providerDeadColumnProjection({
    entities: [{ name: 'Dish', fields: [{ name: 'name', type: 'text' }, { name: 'price', type: 'money' }] }],
    views: [{ id: 'menu', type: 'EntityList', entity: 'Dish', columns: ['name', 'price'] }],
  });
  assert.equal(projection, null);
});

// A waitlist keyed by `email` is a product decision, not a seeding accident, and it is
// the one shape `projectedColumns` would overrule on the way back in.
test('a surface identified by a stripped column keeps it', () => {
  const projection = providerDeadColumnProjection({
    entities: [{
      name: 'Signup',
      fields: [
        { name: 'email', type: 'email' },
        { name: 'phone', type: 'phone' },
        { name: 'tier', type: 'text' },
      ],
    }],
    views: [{ id: 'waitlist', type: 'EntityList', entity: 'Signup', columns: ['email', 'phone', 'tier'] }],
  });
  assert.deepEqual(projection.surfaces.waitlist.columns, ['email', 'tier']);
});

const CONTRACT = {
  app: {
    entities: [{
      name: 'Reservation',
      label: '预约',
      primaryField: 'code',
      fields: [
        { name: 'code', label: '预约编号', type: 'text' },
        { name: 'guest', label: '客人姓名', type: 'text' },
        { name: 'phone', label: '联系电话', type: 'phone' },
        { name: 'cover', label: '封面', type: 'image' },
      ],
    }],
    views: [
      { id: 'reservation-management', type: 'EntityList', entity: 'Reservation', columns: ['code', 'guest', 'phone'] },
      // `columns` is a grid column *count* here, and `cardFields` is the field list — the
      // two things `declaredColumns` has to tell apart. It reads the count as no columns at
      // all (an `Array.isArray` guard) and the card fields as the surface's columns, which
      // is what `@/contract` calls them one step later.
      //
      // It used to read only the first half, so this gallery came through the narrowing
      // whole — not as a decision, but because upstream could not see its fields. That
      // exempted every card-shaped surface in every product from both computed narrowings:
      // measured on a scaffolded ground-handling console, `aircraftType` was correctly
      // written to `forge/unfillable-fields.json`, the List beside it was narrowed, and the
      // Board that declares that field under `cardFields` drew it anyway — one dash per
      // card, reported as `1 column(s) empty on every row`. A card showing a field the
      // provider strips is the same defect as a cell showing it.
      {
        id: 'reservation-gallery',
        type: 'GalleryView',
        entity: 'Reservation',
        columns: 3,
        cardFields: ['code', 'phone', 'cover'],
      },
    ],
    navigation: [{ view: 'reservation-management' }, { view: 'reservation-gallery' }],
  },
};

async function appRoot({ authored = null } = {}) {
  const root = await mkdtemp(path.join(tmpdir(), 'forge-projection-'));
  await mkdir(path.join(root, 'industry'), { recursive: true });
  await writeFile(path.join(root, 'industry/final-app-definition.json'), JSON.stringify(CONTRACT));
  await writeFile(path.join(root, 'industry/fixture-plan.json'), JSON.stringify({
    entities: [{
      entity: 'Reservation',
      identityField: 'code',
      mode: 'initial-data',
      records: [
        { code: 'YD-0823-001', guest: '周女士', phone: '13800000001', cover: '/covers/a.jpg' },
        { code: 'YD-0823-002', guest: '陈先生', phone: '13800000002', cover: '/covers/b.jpg' },
      ],
    }],
  }));
  if (authored) {
    await writeFile(path.join(root, 'industry/surface-projection.json'), JSON.stringify(authored));
  }
  return root;
}

test('@/contract loses the column, on a table and on a gallery alike', async () => {
  const { columnsDropped } = await surfaceProjectionFor(await appRoot(), CONTRACT);
  const projected = projectContract(CONTRACT, { columnsDropped });
  const byId = new Map(projected.views.map(view => [view.id, view]));

  assert.deepEqual(byId.get('reservation-management').columns, ['code', 'guest']);
  // `phone` goes from the gallery for the same reason it goes from the list beside it, and
  // the grid count never becomes a column: `3` is not in this list and must never be.
  assert.deepEqual(byId.get('reservation-gallery').columns, ['code', 'cover']);
  assert.deepEqual(
    projectContract(CONTRACT, {}).views.find(view => view.id === 'reservation-management').columns,
    ['code', 'guest', 'phone'],
    'and it is the projection doing it, not something else in the projection',
  );
});

// A human narrowing further is a product decision; the computed one only fills in where
// nobody made one.
test('an authored entry wins for the surface it names', async () => {
  const root = await appRoot({
    authored: {
      surfaces: { 'reservation-management': { columns: ['code'], reason: 'the list is a picker, nothing else' } },
    },
  });
  const { projection, columnsDropped } = await surfaceProjectionFor(root, CONTRACT);

  assert.deepEqual(projection.surfaces['reservation-management'].columns, ['code']);
  assert.deepEqual([...columnsDropped.get('reservation-management')], ['guest', 'phone']);
});

// The whole point, end to end: the gate that reported the column now has the file it was
// asking for, written by the same run that built the app.
test('the projection a scaffold writes for itself clears the gate', async () => {
  const root = await appRoot();
  assert.equal((await fixtureIntegrityGate(root)).status, 'fail', 'premise: it fails without one');

  const { file, projection } = await surfaceProjectionFor(root, CONTRACT);
  await writeFile(path.join(root, file), JSON.stringify(projection));

  const result = await fixtureIntegrityGate(root);
  assert.deepEqual(
    (result.problems ?? []).filter(problem => problem.what === 'column the provider never fills'),
    [],
  );
});

// Two copies of the rule survive this change -- forge's, and the upstream one the
// narrowing reads. They answer the same question and are checked against each other here
// rather than left to agree by inspection.
test('forge and the compiler read the same strip rule', () => {
  const fields = [
    { name: 'phone', type: 'phone' },
    { name: 'email', type: 'email' },
    { name: 'note', type: 'text', sensitive: true },
    { name: 'guest', type: 'text' },
    { name: 'cover', type: 'image' },
    undefined,
  ];
  for (const field of fields) {
    assert.equal(providerStripsField(field), stripsUpstream(field), JSON.stringify(field));
  }
});
