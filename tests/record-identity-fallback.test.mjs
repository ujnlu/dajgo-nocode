import assert from 'node:assert/strict';
import path from 'node:path';
import test from 'node:test';
import { fileURLToPath } from 'node:url';

import { compileDomainPlan, inferredIdentityField } from '../packages/shared/scripts/domain-plan.mjs';
import { fixtureIdentityField } from '../packages/shared/scripts/generation-governance.mjs';

// What names a record, asked by three readers that have to agree.
//
// The fixture planner picks a field and *fills* it (`fixtureIdentityField`); the contract
// compiles `primaryField ?? fields[0].name` and prints it as the record's title; the
// domain plan compiled `primaryField ?? 'id'`, and the shipped seeder drops any record
// whose `data[entity.primaryField]` is undefined. `id` is never a declared field, so the
// third answer meant: every entity whose payload declared no `primaryField` seeded zero
// of the records its own plan claimed, on every page, with every static gate green until
// `seeding` ran after scaffold -- past the point `derive` can still be re-run.
//
// These assertions go through the shipped seeder rather than over the source text,
// because the defect was two rules agreeing on paper and disagreeing at runtime.
const ADAPTER = path.join(
  path.dirname(fileURLToPath(import.meta.url)),
  '../packages/shared/ProviderAdapters/local-sqlite/server/manus-domain',
);
const loadSeeder = () => import(path.join(ADAPTER, 'demo-fixtures.ts'));

// The real shape from the run that found this: relations and a status first, the field a
// person would actually read the row by further down.
const ROUTINE_ITEM = {
  name: 'RoutineItem',
  label: '训练项目',
  fields: [
    { name: 'routine', label: '训练计划', type: 'relation', relationEntity: 'Routine' },
    { name: 'day', label: '训练日', type: 'status', options: [{ value: '周一' }, { value: '周二' }] },
    { name: 'sets', label: '组数', type: 'number' },
    { name: 'reps', label: '次数', type: 'text' },
  ],
};

const planFor = entities => compileDomainPlan({
  app: { name: 'x', entities, views: [], navigation: [] },
  audience: 'tob',
});

const entityInPlan = (plan, name) => plan.entities.find(entity => entity.name === name);

test('an entity that declares no primaryField is named by a field it actually has', () => {
  const plan = planFor([ROUTINE_ITEM]);
  const identity = entityInPlan(plan, 'RoutineItem').primaryField;
  assert.notEqual(identity, 'id', 'the plan named a field the entity does not declare');
  assert.ok(
    ROUTINE_ITEM.fields.some(field => field.name === identity),
    `plan named \`${identity}\`, which is not one of this entity's fields`,
  );
});

test('the plan and the fixture planner name the same field, so one fills what the other asks for', () => {
  // The coupling that matters: the seeder's drop rule tests the plan's `primaryField`,
  // and the only field guaranteed to carry a value is the one the planner chose.
  const shapes = [
    ROUTINE_ITEM,
    { name: 'MealPhoto', fields: [
      { name: 'client', type: 'relation' },
      { name: 'photo', type: 'image' },
      { name: 'date', type: 'date' },
      { name: 'notes', type: 'longText' },
    ] },
    { name: 'ClientMessage', fields: [
      { name: 'client', type: 'relation' },
      { name: 'content', type: 'longText', required: true },
      { name: 'sender', type: 'status', options: [{ value: '客户' }] },
    ] },
  ];
  for (const entity of shapes) {
    assert.equal(
      inferredIdentityField(entity),
      fixtureIdentityField(entity),
      `${entity.name}: the plan and the fixture planner disagree about which field names the record`,
    );
  }
});

test('a declared primaryField is still honoured exactly as written', () => {
  const declared = { ...ROUTINE_ITEM, primaryField: 'reps' };
  assert.equal(entityInPlan(planFor([declared]), 'RoutineItem').primaryField, 'reps');
  assert.equal(inferredIdentityField(declared), 'reps');
});

test('the shipped seeder keeps the records a primaryField-less entity declares', async () => {
  const { buildDemoFixtures } = await loadSeeder();
  const plan = planFor([ROUTINE_ITEM]);
  const records = [
    { day: '周一', sets: 4, reps: '8-10次' },
    { day: '周二', sets: 3, reps: '12次' },
  ];
  const fixturePlan = {
    schemaVersion: 1,
    mode: 'demo',
    entities: [{ entity: 'RoutineItem', mode: 'initial-data', identityField: 'sets', records }],
  };
  const seeded = buildDemoFixtures(plan, undefined, fixturePlan);
  assert.equal(
    seeded.filter(fixture => fixture.entity === 'RoutineItem').length,
    records.length,
    'the plan claimed these records and the runtime seeded fewer -- every page of this entity opens empty',
  );
});
