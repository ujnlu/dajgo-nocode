import assert from 'node:assert/strict';
import { readFile, readdir } from 'node:fs/promises';
import path from 'node:path';
import test from 'node:test';
import {
  collectCreateSatisfiabilityErrors,
  validateAppContract,
} from '../packages/shared/scripts/validate-app-contract.mjs';

// Recorded run (user-pasted Mac run, v10 generated-tob): every create of
// MemorialDeceased answered 400 "MemorialDeceased.slug is required" because the
// field was required + readOnly with nothing deriving it — unsendable by any
// surface. The contract was accepted, the app built, and browser QA reported it as
// six form-projection defects across two viewports.
const MEMORIAL = {
  entities: [
    {
      name: 'MemorialDeceased',
      stateField: 'status',
      fields: [
        { name: 'fullName', type: 'text', required: true },
        { name: 'slug', type: 'text', required: true, readOnly: true },
        { name: 'status', type: 'status', required: true, options: ['draft', 'published'] },
      ],
    },
  ],
  actions: [{ id: 'create_memorial_profile', type: 'create', entity: 'MemorialDeceased' }],
  views: [
    {
      id: 'deceased-form',
      type: 'EntityForm',
      entity: 'MemorialDeceased',
      fields: ['fullName'],
      actions: ['create'],
    },
  ],
};

function withEntityFields(fields, overrides = {}) {
  return {
    ...MEMORIAL,
    ...overrides,
    entities: [{ ...MEMORIAL.entities[0], fields }],
  };
}

test('a required field no surface can send is rejected with the runtime error it causes', () => {
  const [error, ...rest] = collectCreateSatisfiabilityErrors(MEMORIAL);

  assert.deepEqual(rest, [], 'the state field default and fullName are satisfiable');
  assert.match(error, /MemorialDeceased\.slug/u);
  assert.match(error, /readOnly/u);
  // The repair phase must see the exact 400 this contract produces, plus every way out.
  assert.match(error, /"MemorialDeceased\.slug is required"/u);
  for (const remedy of ['EntityForm', 'default', 'autonumber', 'rules.assignment', 'required']) {
    assert.ok(error.includes(remedy), `${remedy} must be named as a remedy`);
  }
});

test('the contract gate blocks, so the defect cannot reach a build', () => {
  assert.throws(
    () => validateAppContract({ app: MEMORIAL }),
    /Invalid final app contract:[\s\S]*MemorialDeceased\.slug cannot reach create/u,
  );
});

test('a required field left out of a restricted form is rejected too', () => {
  const errors = collectCreateSatisfiabilityErrors(withEntityFields([
    { name: 'fullName', type: 'text', required: true },
    { name: 'graveNumber', type: 'text', required: true },
  ]));

  assert.equal(errors.length, 1);
  assert.match(errors[0], /MemorialDeceased\.graveNumber cannot reach create: no EntityForm/u);
});

test('a required server-owned type is rejected even without readOnly', () => {
  const errors = collectCreateSatisfiabilityErrors(withEntityFields([
    { name: 'fullName', type: 'text', required: true },
    { name: 'registeredAt', type: 'createdTime', required: true },
  ]));

  assert.equal(errors.length, 1);
  assert.match(errors[0], /registeredAt cannot reach create: its createdTime type is server-owned/u);
});

test('every way the create path really supplies a value is accepted', () => {
  const cases = {
    default: { fields: [{ name: 'slug', type: 'text', required: true, default: 'memorial' }] },
    autonumber: { fields: [{ name: 'slug', type: 'autonumber', required: true, readOnly: true }] },
    'state default': { fields: [{ name: 'status', type: 'status', required: true, options: ['draft'] }] },
    'authority field': { fields: [{ name: 'ownerId', type: 'user', required: true, readOnly: true }] },
    'assignment effect': {
      fields: [{ name: 'slug', type: 'text', required: true, readOnly: true }],
      overrides: {
        rules: { assignment: { own: { entity: 'MemorialDeceased', effect: { set: { slug: '$record.fullName' } } } } },
      },
    },
    'record_created workflow': {
      fields: [{ name: 'slug', type: 'text', required: true, readOnly: true }],
      overrides: {
        workflows: [{
          id: 'stamp',
          trigger: { type: 'record_created', entity: 'MemorialDeceased' },
          steps: [{ type: 'update_record', values: { slug: '$user.id' } }],
        }],
      },
    },
    initialValues: {
      fields: [{ name: 'slug', type: 'text', required: true, readOnly: true }],
      overrides: {
        views: [{
          id: 'deceased-form',
          type: 'EntityForm',
          entity: 'MemorialDeceased',
          fields: ['fullName'],
          initialValues: { slug: 'memorial-1' },
        }],
      },
    },
    'form field': {
      fields: [{ name: 'slug', type: 'text', required: true }],
      overrides: {
        views: [{ id: 'deceased-form', type: 'EntityForm', entity: 'MemorialDeceased', fields: ['slug'] }],
      },
    },
  };

  for (const [label, { fields, overrides }] of Object.entries(cases)) {
    const errors = collectCreateSatisfiabilityErrors(withEntityFields(fields, overrides ?? {}));
    assert.deepEqual(errors, [], `${label} must satisfy create`);
  }
});

test('a form that lists no fields leaves every writable field available', () => {
  const errors = collectCreateSatisfiabilityErrors(withEntityFields(
    [{ name: 'graveNumber', type: 'text', required: true }],
    { views: [{ id: 'deceased-form', type: 'EntityForm', entity: 'MemorialDeceased' }] },
  ));

  assert.deepEqual(errors, []);
});

test('an entity nothing creates is not judged on its create path', () => {
  const errors = collectCreateSatisfiabilityErrors({
    entities: MEMORIAL.entities,
    views: [{ id: 'deceased-list', type: 'EntityList', entity: 'MemorialDeceased', actions: ['update'] }],
  });

  assert.deepEqual(errors, []);
});

test('a list offering create is a create surface, form or not', () => {
  const errors = collectCreateSatisfiabilityErrors({
    entities: MEMORIAL.entities,
    views: [{ id: 'deceased-list', type: 'EntityList', entity: 'MemorialDeceased', actions: ['create', 'update'] }],
  });

  assert.equal(errors.length, 1, 'the readOnly required field is still unsendable');
  assert.match(errors[0], /MemorialDeceased\.slug/u);
});

test('nested create surfaces are reached through their container', () => {
  const errors = collectCreateSatisfiabilityErrors({
    entities: MEMORIAL.entities,
    views: [{
      id: 'split',
      type: 'SplitView',
      secondary: { id: 'nested-form', type: 'EntityForm', entity: 'MemorialDeceased', fields: ['fullName'] },
    }],
  });

  assert.match(errors[0] ?? '', /MemorialDeceased\.slug/u);
});

// Ratchet: the shipped packs are the contracts real runs start from, so this class
// of defect cannot re-enter through pack data either.
test('every shipped industry pack can create every entity it offers create for', async () => {
  const packsRoot = 'packages/shared/IndustryPacks';
  const unsatisfiable = [];
  let packs = 0;
  for (const audience of await readdir(packsRoot)) {
    for (const pack of await readdir(path.join(packsRoot, audience))) {
      const definitionPath = path.join(packsRoot, audience, pack, 'app-definition.json');
      const definition = await readFile(definitionPath, 'utf8').catch(() => null);
      if (definition === null) continue;
      packs += 1;
      const contract = JSON.parse(definition);
      for (const error of collectCreateSatisfiabilityErrors(contract.app ?? contract)) {
        unsatisfiable.push(`${audience}/${pack}: ${error}`);
      }
    }
  }

  assert.ok(packs > 100, `expected the pack library, scanned ${packs}`);
  assert.deepEqual(unsatisfiable, []);
});
