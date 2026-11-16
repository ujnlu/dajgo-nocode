import { forgeFile, sharedFile } from './paths.mjs';
import assert from 'node:assert/strict';
import test from 'node:test';
const { compileDomainPlan } = await import(await sharedFile('scripts/domain-plan.mjs'));
const { projectContract } = await import(await forgeFile('scripts/open-shell.mjs'));

test('declared image framing survives both server compilation and client projection', () => {
  const fields = [
    { name: 'diagram', type: 'image', imageFit: 'contain' },
    { name: 'portrait', type: 'image', imageFit: 'cover' },
    { name: 'map', type: 'image', imageFit: 'contain' },
    { name: 'photo', type: 'image' },
  ];
  const contract = { app: { id: 'catalog', entities: [{ name: 'Item', fields }] } };
  for (const compiled of [compileDomainPlan(contract), projectContract(contract)]) {
    const result = compiled.entities[0].fields;
    assert.deepEqual(fields.map(input => result.find(field => field.name === input.name).imageFit), ['contain', 'cover', 'contain', undefined]);
  }
});

test('arbitrary CSS and framing on non-image fields never enter either runtime contract', () => {
  const contract = { app: { id: 'catalog', entities: [{ name: 'Item', fields: [
    { name: 'unsafe', type: 'image', imageFit: 'fill;display:none' },
    { name: 'description', type: 'text', imageFit: 'contain' },
  ] }] } };
  for (const compiled of [compileDomainPlan(contract), projectContract(contract)]) {
    assert.ok(compiled.entities[0].fields.every(field => !Object.hasOwn(field, 'imageFit')));
  }
});
