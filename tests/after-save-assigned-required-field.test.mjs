import assert from 'node:assert/strict';
import test from 'node:test';
import { compileDomainPlan } from '../packages/shared/scripts/domain-plan.mjs';

// The memorial pack in miniature: slug is required, readOnly, and derived from
// $record.id by an after_save workflow -- so no create can ever supply it.
const contract = {
  audience: 'toc',
  app: {
    entities: [{
      name: 'MemorialDeceased',
      primaryField: 'fullName',
      fields: [
        { name: 'fullName', label: 'Name', type: 'text', required: true },
        { name: 'slug', label: 'Slug', type: 'text', required: true, readOnly: true },
        { name: 'graveNumber', label: 'Grave', type: 'text', required: true },
      ],
    }],
    rules: {
      assignment: {
        generate_identity: {
          entity: 'MemorialDeceased',
          effect: { set: { slug: '$record.id' } },
        },
      },
    },
    workflows: [{
      id: 'generate_identity',
      trigger: { type: 'record_created', entity: 'MemorialDeceased', phase: 'after_save' },
      steps: [{ id: 'apply', type: 'update_record', values: { slug: '$record.id' } }],
    }],
  },
};

const fieldsOf = plan => Object.fromEntries(
  plan.entities.find(entity => entity.name === 'MemorialDeceased').fields.map(f => [f.name, f]),
);

test('an after-save assigned required field stops blocking insert', () => {
  const fields = fieldsOf(compileDomainPlan(contract));
  assert.equal(fields.slug.nullable, true);
  assert.equal(fields.slug.assignedOnCreate, true);
});

test('a required field nobody assigns stays non-nullable', () => {
  const fields = fieldsOf(compileDomainPlan(contract));
  assert.equal(fields.fullName.nullable, false);
  assert.equal(fields.graveNumber.nullable, false);
  assert.equal(fields.fullName.assignedOnCreate, undefined);
});

test('an assignment for another entity never leaks across', () => {
  const crossed = structuredClone(contract);
  crossed.app.rules.assignment.generate_identity.entity = 'SomethingElse';
  crossed.app.workflows[0].trigger.entity = 'SomethingElse';
  const fields = fieldsOf(compileDomainPlan(crossed));
  assert.equal(fields.slug.nullable, false);
});

test('an optional assigned field is untouched', () => {
  const optional = structuredClone(contract);
  optional.app.entities[0].fields[1].required = false;
  const fields = fieldsOf(compileDomainPlan(optional));
  assert.equal(fields.slug.nullable, true);
  assert.equal(fields.slug.assignedOnCreate, undefined);
});
