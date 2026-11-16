import assert from 'node:assert/strict';
import { readFile } from 'node:fs/promises';
import { register } from 'node:module';
import path from 'node:path';
import { fileURLToPath, pathToFileURL } from 'node:url';
import test from 'node:test';
import { compileDomainPlan } from '../../shared/scripts/domain-plan.mjs';

const ROOT = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..', '..', '..');
const REPOSITORY = path.join(ROOT, 'packages/shared/ProviderAdapters/local-sqlite/server/manus-domain/repository.ts');

test('readFields is projected at the common public record boundary', async () => {
  const source = await readFile(REPOSITORY, 'utf8');
  assert.match(source, /export function readableFieldsFor/u);
  assert.match(source, /readableFieldsFor\(actor, entityName\)/u);
  assert.match(source, /export function projectRecordFields/u);
  assert.ok(source.indexOf('Object.assign(result, formulaValuesFor')
    < source.indexOf('projectReadableRecord(response, entityName, actor)'),
  'read projection must be the final field boundary after formulas are formed');
  const calculation = source.slice(source.indexOf('function calculateRollups'), source.indexOf('function withRollups('));
  const rollups = source.slice(source.indexOf('function withRollups('), source.indexOf('function readableStoredRecords('));
  assert.ok(calculation.indexOf('rollupValuesFor(') >= 0
    && calculation.indexOf('rollupValuesFor(') < calculation.indexOf('Object.assign(record, formulaValuesFor'),
  'dependent formulas are recalculated after rollups');
  assert.ok(rollups.indexOf('calculateRollups(') >= 0
    && rollups.indexOf('calculateRollups(') < rollups.indexOf('projectReadableRecord(record, entityName, actor)'),
  'the public wrapper projects after calculation; real list/get/query behavior is covered separately');
});

test('payload help documents that readFields requires entity read permission', async () => {
  const help = await readFile(path.join(ROOT, 'packages/forge/scripts/payload-help.mjs'), 'utf8');
  assert.match(help, /readFields/u);
  assert.match(help, /readFields[^\n]+requires[^\n]+read/iu);
});

test('readFields never grants entity access and rejects unknown field names', () => {
  const contract = readFields => ({ app: {
    entities: [{ name: 'Order', fields: [{ name: 'salePrice', type: 'currency' }] }],
    roles: { roles: { sales: { entities: { Order: { read: true, readFields } } } } },
  } });
  assert.throws(() => compileDomainPlan({ app: {
    ...contract(['salePrice']).app,
    roles: { roles: { sales: { entities: { Order: { readFields: ['salePrice'] } } } } },
  } }), /readFields requires read permission/u);
  assert.throws(() => compileDomainPlan(contract(['supplierCost'])), /unknown field supplierCost/u);
  assert.doesNotThrow(() => compileDomainPlan(contract(['salePrice'])));
});

test('readFields must retain the entity identity and state fields', () => {
  const app = {
    entities: [{
      name: 'Order', primaryField: 'number', stateField: 'status',
      fields: [{ name: 'number', type: 'text' }, { name: 'status', type: 'enum' }, { name: 'total', type: 'currency' }],
    }],
    roles: { roles: { sales: { entities: { Order: { read: true, readFields: ['total'] } } } } },
  };
  assert.throws(() => compileDomainPlan({ app }), /readFields.*(?:identity|primary).*number/iu);
  app.roles.roles.sales.entities.Order.readFields.push('number');
  assert.throws(() => compileDomainPlan({ app }), /readFields.*state.*status/iu);
  app.roles.roles.sales.entities.Order.readFields.push('status');
  assert.doesNotThrow(() => compileDomainPlan({ app }));
});

test('field projection removes stored, formula and rollup fields that are not readable', async () => {
  process.env.VITEST = '1';
  register('./adapter-resolver.mjs', import.meta.url);
  const { projectRecordFields } = await import(pathToFileURL(REPOSITORY).href);
  const projected = projectRecordFields({
    id: 'o-1', version: 1, visible: 'yes', supplierCost: 4, margin: 6, lineTotal: 10,
    _canUpdate: false,
  }, ['visible', 'supplierCost', 'margin', 'lineTotal'], ['visible']);
  assert.deepEqual(projected, { id: 'o-1', version: 1, visible: 'yes', _canUpdate: false });
});

test('the same readable field scope reaches client surfaces', async () => {
  const [repository, actor, types, fields] = await Promise.all([
    readFile(REPOSITORY, 'utf8'),
    readFile(path.join(ROOT, 'packages/forge/templates/web-db-user/client/src/business/actor.tsx'), 'utf8'),
    readFile(path.join(ROOT, 'packages/forge/templates/web-db-user/client/src/business/types.ts'), 'utf8'),
    readFile(path.join(ROOT, 'packages/forge/templates/web-db-user/client/src/business/records.ts'), 'utf8'),
  ]);
  assert.match(repository, /readableFields: readableFieldsFor\(actor, entityName\)/u);
  assert.match(types, /readonly readableFields: true \| readonly string\[\]/u);
  assert.match(actor, /readableFields: \[\]/u);
  assert.match(fields, /export function readableEntityFields/u);
});
