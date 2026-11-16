import assert from 'node:assert/strict';
import { register } from 'node:module';
import { randomUUID } from 'node:crypto';
import test from 'node:test';
import { compileDomainPlan } from '../../shared/scripts/domain-plan.mjs';
import { projectContract } from '../scripts/open-shell.mjs';

const contract = { app: {
  entities: [{ name: 'Article', primaryField: 'title', fields: [
    { name: 'title', type: 'text' }, { name: 'views', type: 'integer', trackVisits: true },
  ] }], roles: { defaultRole: 'reader', roles: { reader: { access: '*' } } },
} };
test('visit counters reach both runtime and surface and cannot be typed into a form', () => {
  assert.equal(compileDomainPlan(contract).entities[0].fields[1].trackVisits, true);
  assert.equal(projectContract(contract).entities[0].fields[1].trackVisits, true);
  assert.equal(projectContract(contract).entities[0].fields[1].derived, true);
});

let repository;
test.before(async () => {
  process.env.VITEST = '1';
  register('./adapter-resolver.mjs', import.meta.url);
  const { domainPlan } = await import('../../shared/ProviderAdapters/local-sqlite/server/manus-domain/plan.ts');
  domainPlan.entities.find(entity => entity.name === 'Task').fields.push({
    name: 'views', label: 'Views', sourceType: 'integer', logicalType: 'integer', nullable: true, trackVisits: true,
  });
  ({ domainRepository: repository } = await import('../../shared/ProviderAdapters/local-sqlite/server/manus-domain/repository.ts'));
});
test('persisted visits deduplicate retries, enforce row access, and cannot overwrite edits', () => {
  const actor = {id:'owner',role:'member'};
  const first = repository.create('Task',{title:'First',status:'pending',views:999},actor);
  const second = repository.create('Task',{title:'Second',status:'pending'},actor);
  assert.equal(first.views,0);
  const key = randomUUID();
  repository.recordVisit('Task',first.id,key,actor);
  repository.recordVisit('Task',first.id,key,actor);
  repository.recordVisit('Task',first.id,randomUUID(),actor);
  assert.equal(repository.get('Task',first.id,actor).views,2);
  assert.equal(repository.get('Task',first.id,actor).version,first.version);
  assert.equal(repository.get('Task',second.id,actor).views,0);
  assert.throws(()=>repository.recordVisit('Task',second.id,key,actor),/idempotency/u);
  assert.throws(()=>repository.recordVisit('Task',second.id,randomUUID(),{id:'stranger',role:'member'}));
  assert.throws(()=>repository.recordVisit('Task','missing',randomUUID(),actor));
  assert.equal(repository.update('Task',first.id,{title:'Edited',views:777},first.version,actor).views,2);
});
