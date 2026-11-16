import assert from 'node:assert/strict';
import test from 'node:test';
import { mkdtemp, mkdir, readFile, writeFile } from 'node:fs/promises';
import os from 'node:os';
import path from 'node:path';
import { domainBehaviourModule, refreshPlatformDatabaseInitialData } from '../packages/shared/scripts/compile-database-provider.mjs';

const text = (name, extra = {}) => ({ name, logicalType: 'text', nullable: false, ...extra });
const all = { read: true, create: true, update: true, delete: true, scope: 'tenant' };
const plan = {
  entities: [
    { name: 'Amortization', primaryField: 'title', fields: [
      text('category', { nullable: true, options: [{ value: 'Furniture' }] }),
      text('asset', { logicalType: 'relation', relation: 'Asset' }),
      text('endDate', { logicalType: 'date' }), text('startDate', { logicalType: 'date' }),
      text('tenantId'), text('title'),
    ] },
    { name: 'Asset', primaryField: 'name', fields: [text('address'), text('name'), text('tenantId')] },
  ],
  policies: [
    { kind: 'role', id: 'manager', definition: { entities: { Amortization: all, Asset: all } } },
    { kind: 'role', id: 'viewer', definition: { entities: { Amortization: { read: true } } } },
  ],
  relations: [{ sourceEntity: 'Amortization', sourceField: 'asset', targetEntity: 'Asset' }],
  workflows: [], actions: [], stateMachines: [],
};
const fixtures = { entities: [
  { entity: 'Amortization', records: [{ category: 'Furniture', title: 'Annual furniture', asset: 'Riverside', startDate: '2026-03-01', endDate: '2027-03-01', tenantId: 'Example' }] },
  { entity: 'Asset', records: [{ name: 'Riverside', address: '10 River Road', tenantId: 'Example' }] },
] };

test('a closed-set text field is never updated with an invented option; prefer the primary field', () => {
  const source = domainBehaviourModule(plan, fixtures);
  assert.match(source, /"title": 'domain-behaviour-probe-2'/u);
  assert.doesNotMatch(source, /"category": 'domain-behaviour-probe-2'/u);
});

test('a primary field minimum length cannot turn a valid free-text update probe into invalid input', () => {
  const input = structuredClone(plan);
  input.entities[0].fields.unshift(text('notes', { nullable: true }));
  input.entities[0].fields.find(field => field.name === 'title').validation = { minLength: 40 };
  const accepted = structuredClone(fixtures);
  accepted.entities[0].records[0].title = 'A sufficiently descriptive annual furniture amortization title';
  const source = domainBehaviourModule(input, accepted);
  assert.match(source, /"notes": 'domain-behaviour-probe-2'/u);
  assert.doesNotMatch(source, /"title": 'domain-behaviour-probe-2'/u);
});

test('a satisfiable minimum length still permits the primary text update', () => {
  const input = structuredClone(plan);
  input.entities[0].fields.find(field => field.name === 'title').validation = { minLength: 3 };
  assert.match(domainBehaviourModule(input, fixtures), /"title": 'domain-behaviour-probe-2'/u);
});

test('uses fixture scalar values, preserving the actual valid date interval', () => {
  const source = domainBehaviourModule(plan, fixtures);
  assert.match(source, /"startDate": "2026-03-01"/u);
  assert.match(source, /"endDate": "2027-03-01"/u);
  assert.match(source, /"address": "10 River Road"/u);
});

test('relations are created by the same authorized actor, never assigned a fixture label or invented id', () => {
  const source = domainBehaviourModule(plan, fixtures);
  assert.match(source, /"asset": probeRelated\("Asset", actor/u);
  // fb8f0a7b 起依赖行由 `probeAuthor` 定身份：契约里真正持有 create 的角色；探针自己就是那个
  // 角色时原样返回 actor（这里 manager 建 Asset，所以仍是同一个人）。70e07a8d 又给合计守恒那条
  // 测试加了 `overrides`。两处都仍走 repository 与真实授权，不是绕过去。
  assert.match(source, /const relatedCreatorRole: Record<string, string> = \{"Asset":"manager"\};/u);
  assert.match(source, /if \(!author \|\| author === actor\.role\) return actor;/u);
  assert.match(source, /const author = probeAuthor\(entityName, actor\);\n\s*const created = domainRepository\.create\(entityName, \{ \.\.\.values, \.\.\.\(overrides \?\? \{\}\) \}, author\);/u);
  assert.doesNotMatch(source, /"asset": ['"](?:domain-behaviour-probe|Riverside)['"]/u);
});

test('every probe transaction rolls back dependencies and workflow side effects, even after failures', () => {
  const source = domainBehaviourModule(plan, fixtures);
  assert.match(source, /beforeEach\([\s\S]*SAVEPOINT domain_behaviour_probe/u);
  assert.match(source, /afterEach\([\s\S]*ROLLBACK TO SAVEPOINT domain_behaviour_probe/u);
  assert.match(source, /RELEASE SAVEPOINT domain_behaviour_probe/u);
});

test('a field-restricted role only updates its granted field', () => {
  const input = structuredClone(plan);
  input.policies[0].definition.entities.Amortization.updateFields = ['notes'];
  input.entities[0].fields.push(text('notes', { nullable: true }));
  const source = domainBehaviourModule(input, fixtures);
  assert.match(source, /"notes": 'domain-behaviour-probe-2'/u);
  assert.doesNotMatch(source, /"title": 'domain-behaviour-probe-2'/u);
});

test('the required-field refusal starts from an otherwise valid payload and removes one writable field', () => {
  const source = domainBehaviourModule(plan, fixtures);
  assert.match(source, /delete values\["title"\]/u);
  assert.match(source, /domainRepository\.create\("Amortization", values, actor\)/u);
});

test('the denied probe asserts FORBIDDEN, so validation errors cannot masquerade as authorization', () => {
  const source = domainBehaviourModule(plan, fixtures);
  assert.match(source, /toThrowError\(expect\.objectContaining\(\{ code: 'FORBIDDEN' \}\)\)/u);
});

test('missing related entity metadata generates an explicit failing prerequisite, not an undefined helper', () => {
  const input = structuredClone(plan);
  input.entities = input.entities.slice(0, 1);
  const source = domainBehaviourModule(input, fixtures);
  assert.match(source, /function probeRelated/u);
  assert.match(source, /Probe needs fixture metadata for relation/u);
});

test('the fixture-apply refresh hook rewrites local probes from the newly accepted fixture plan only', async () => {
  const root = await mkdtemp(path.join(os.tmpdir(), 'generated-probe-refresh-'));
  await Promise.all(['industry', '.manus', '.data', 'server/manus-domain'].map(name => mkdir(path.join(root, name), { recursive: true })));
  await Promise.all([
    writeFile(path.join(root, '.manus/provider-manifest.json'), JSON.stringify({ provider: 'local-sqlite' })),
    writeFile(path.join(root, 'industry/domain-plan.json'), JSON.stringify(plan)),
    writeFile(path.join(root, 'industry/fixture-plan.json'), JSON.stringify(fixtures)),
    writeFile(path.join(root, 'server/manus-domain/domain.behaviour.test.ts'), 'old generated probe'),
    writeFile(path.join(root, 'server/manus-domain/business-rules.ts'), 'preserve authored hooks'),
    writeFile(path.join(root, '.data/app.sqlite'), 'preserve live data'),
  ]);
  const result = await refreshPlatformDatabaseInitialData({ appRoot: root });
  const source = await readFile(path.join(root, 'server/manus-domain/domain.behaviour.test.ts'), 'utf8');
  assert.equal(result.status, 'refreshed');
  assert.match(source, /"startDate": "2026-03-01"/u);
  assert.match(source, /"endDate": "2027-03-01"/u);
  assert.equal(await readFile(path.join(root, '.data/app.sqlite'), 'utf8'), 'preserve live data');
  assert.equal(await readFile(path.join(root, 'server/manus-domain/business-rules.ts'), 'utf8'), 'preserve authored hooks');
});

test('rollup overrides omit required relation samples instead of creating an unused duplicate parent', () => {
  const input = {
    entities: [
      { name: 'Invoice', primaryField: 'name', fields: [text('name'), {
        name: 'total', derived: true, rollup: { entity: 'Line', via: 'invoice', field: 'amount', aggregate: 'sum' },
      }] },
      { name: 'Line', primaryField: 'name', fields: [text('name'), text('invoice', { logicalType: 'relation', relation: 'Invoice' }), text('amount', { logicalType: 'number' })] },
    ],
    policies: [{ kind: 'role', id: 'admin', definition: { access: '*' } }],
    workflows: [], actions: [], stateMachines: [],
  };
  const source = domainBehaviourModule(input);
  const rollup = source.slice(source.indexOf('keeps Invoice.total'));
  assert.doesNotMatch(rollup, /"invoice": probeRelated/u);
  assert.equal((rollup.match(/"invoice":/gu) ?? []).length, 1);
  assert.equal((rollup.match(/"amount":/gu) ?? []).length, 1);
  assert.match(rollup, /"invoice": parent.id/u);
});
