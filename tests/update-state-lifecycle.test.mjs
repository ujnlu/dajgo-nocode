import test from 'node:test';
import assert from 'node:assert/strict';
import { register } from 'node:module';
import { mkdtempSync } from 'node:fs';
import { tmpdir } from 'node:os';
import path from 'node:path';
import { DatabaseSync } from 'node:sqlite';

register('../packages/forge/tests/adapter-resolver.mjs', import.meta.url);
process.env.APP_DATA_DIR = mkdtempSync(path.join(tmpdir(), 'update-state-lifecycle-'));
delete process.env.VITEST;
const base = '../packages/shared/ProviderAdapters/local-sqlite/server/manus-domain/';
const { domainPlan: plan } = await import(`${base}plan.ts`);
const models = [
  { entity: 'StockLot', field: 'status', from: 'stored', to: 'released', wildcard: false },
  { entity: 'RoomBooking', field: 'stage', from: 'reserved', to: 'cancelled', wildcard: true },
];
const field = name => ({ name, sourceType: 'text', logicalType: 'string', nullable: true });
plan.entities = models.map(m => ({ name: m.entity, label: m.entity, primaryField: 'name', stateField: m.field,
  fields: ['name', m.field, 'reason', 'ownerId', 'auxiliary', 'ready'].map(field) }));
plan.entities.push({ name: 'Notice', label: 'Notice', primaryField: 'name', fields: [field('name'), field('source')] });
plan.stateMachines = models.flatMap(m => [
  // An earlier machine with the same target must not supply the primary field's edge.
  { entity: m.entity, field: 'auxiliary', states: [{value: 'waiting'}, {value: m.to}],
    transitions: [{from: ['waiting'], to: m.to, allowedRoles: ['forbidden-role']}] },
  { entity: m.entity, field: m.field, states: [{value: m.from}, {value: m.to}],
    transitions: [{from: [m.wildcard ? '*' : m.from], to: m.to, allowedRoles: ['operator'],
      requireFields: ['reason'], condition: {field: 'ready', operator: '==', value: 'yes'}, guard: 'record.ownerId == user.id'}] },
]);
plan.policies = [
  {kind: 'role', id: 'operator', definition: {access: '*'}},
  {kind: 'role', id: 'editor', definition: {access: '*'}},
  {kind: 'role', id: 'limited', definition: {entities: Object.fromEntries(models.map(m =>
    [m.entity, {read: true, update: true, updateFields: ['name']}]))}},
];
plan.actions = [];
plan.workflows = models.map(m => ({id: `${m.entity}-notice`, definition: {enabled: true},
  trigger: {type: 'record_transitioned', entity: m.entity, field: m.field, to: m.to},
  steps: [{type: 'create_record', entity: 'Notice', values: {name: 'Changed', source: '$record.id'}}]}));
const { businessRules: hooks } = await import(`${base}business-rules.ts`);
const { domainDatabase: db } = await import(`${base}database.ts`);
const { domainRepository: repo } = await import(`${base}repository.ts`);
db.exec('CREATE TABLE hook_effects (source TEXT, phase TEXT)');
const actor = {id: 'operator-a', role: 'operator'};
function snapshot() {
  const other = new DatabaseSync(path.join(process.env.APP_DATA_DIR, 'app.sqlite'));
  try { return Object.fromEntries(['manus_records', 'manus_audit', 'hook_effects'].map(table =>
    [table, other.prepare(`SELECT * FROM ${table} ORDER BY rowid`).all()])); }
  finally { other.close(); }
}
function reset() { for (const key of ['beforeTransition', 'afterTransition', 'afterUpdate']) delete hooks[key]; }
test.beforeEach(reset);
test.after(() => db.close());
function fixture(m, extra = {}) {
  return repo.create(m.entity, {name: 'Lifecycle', [m.field]: m.from, auxiliary: 'waiting', ready: 'yes', ...extra}, actor);
}
function update(m, row, input = {}, version = row.version, user = actor) {
  return repo.update(m.entity, row.id, {[m.field]: m.to, reason: 'Requested', ...input}, version, user);
}
const notices = id => repo.rows('Notice').filter(n => n.source === id);

for (const m of models) {
  test(`${m.entity}: transition hooks receive normalized update candidate separately from old record`, () => {
    const row = fixture(m, {reason: 'Original reason'}); const contexts = [];
    for (const phase of ['beforeTransition', 'afterTransition']) {
      const verify = context => {
        assert.equal(context.record.reason, 'Original reason');
        assert.equal(context.record[m.field], m.from);
        assert.equal(context.values.reason, 'Requested');
        assert.equal(context.values[m.field], m.to);
        assert.equal(context.values.ownerId, actor.id);
        assert.equal(context.values.unknownInput, undefined);
        contexts.push(context);
      };
      hooks[phase] = phase === 'beforeTransition' ? verify : (_stored, context) => verify(context);
    }
    const changed = update(m, row, {ownerId: 'forged-owner', unknownInput: 'not declared'});
    assert.equal(contexts.length, 2);
    assert.equal(changed.ownerId, actor.id);
    assert.equal(changed.reason, contexts[0].values.reason);
  });
  test(`${m.entity}: candidate-based hook rejection rolls back every update write`, () => {
    const row = fixture(m, {reason: 'Original reason'}); const before = snapshot();
    hooks.beforeTransition = context => {
      if (context.values.reason === 'Rejected reason') {
        db.prepare('INSERT INTO hook_effects VALUES (?,?)').run(row.id, 'candidate refusal');
        throw new Error('candidate-based refusal');
      }
    };
    assert.throws(() => update(m, row, {reason: 'Rejected reason'}), /candidate-based refusal/);
    assert.deepEqual(snapshot(), before);
  });
  test(`${m.entity}: ordinary/unchanged-state update invokes only afterUpdate`, () => {
    const row = fixture(m); const calls = [];
    hooks.beforeTransition = () => calls.push('before');
    hooks.afterTransition = () => calls.push('after');
    hooks.afterUpdate = () => calls.push('update');
    const edited = repo.update(m.entity, row.id, {name: 'Edited'}, row.version, actor);
    repo.update(m.entity, row.id, {[m.field]: m.from}, edited.version, actor);
    assert.deepEqual(calls, ['update', 'update']);
    assert.equal(notices(row.id).length, 0);
  });
  test(`${m.entity}: one before hook, persistence, afterUpdate, workflow, after hook in order`, () => {
    const row = fixture(m); const calls = [];
    function contextOK(context) {
      assert.equal(context.entity, m.entity); assert.equal(context.actor, actor);
      assert.equal(context.record.id, row.id); assert.equal(context.record.version, row.version);
      assert.equal(context.record[m.field], m.from); assert.equal(context.to, m.to);
    }
    hooks.beforeTransition = context => {
      contextOK(context); calls.push('before');
      assert.equal(repo.get(m.entity, row.id, actor)[m.field], m.from);
    };
    hooks.afterUpdate = stored => {
      calls.push('update'); assert.equal(stored[m.field], m.to);
      assert.equal(notices(row.id).length, 0);
    };
    hooks.afterTransition = (stored, context) => {
      contextOK(context); calls.push('after');
      assert.equal(stored[m.field], m.to); assert.equal(stored.version, row.version + 1);
      assert.equal(notices(row.id).length, 1);
    };
    update(m, row);
    assert.deepEqual(calls, ['before', 'update', 'after']);
  });
  test(`${m.entity}: required reason must exist in accepted final candidate`, () => {
    const row = fixture(m); const before = snapshot();
    assert.throws(() => update(m, row, {reason: ''}), /Transition required field is missing: reason/);
    assert.deepEqual(snapshot(), before);
    const reasonSaved = repo.update(m.entity, row.id, {reason: 'Already supplied'}, row.version, actor);
    assert.equal(repo.update(m.entity, row.id, {[m.field]: m.to}, reasonSaved.version, actor).reason, 'Already supplied');
  });
  test(`${m.entity}: condition sees accepted final values, not just old row`, () => {
    const row = fixture(m, {ready: 'no'});
    assert.equal(update(m, row, {ready: 'yes'})[m.field], m.to);
    const other = fixture(m); const before = snapshot();
    assert.throws(() => update(m, other, {ready: 'no'}), {code: 'FORBIDDEN'});
    assert.deepEqual(snapshot(), before);
  });
  test(`${m.entity}: invalid edge, role, field scope, protected owner and stale version refuse atomically`, () => {
    const row = fixture(m); const before = snapshot(); let afterCalls = 0;
    hooks.afterTransition = hooks.afterUpdate = () => afterCalls++;
    if (!m.wildcard) assert.throws(() => update(m, row, {[m.field]: 'unknown'}), {code: 'BAD_REQUEST'});
    for (const role of ['editor', 'limited']) assert.throws(() => update(m, row, {}, row.version, {...actor, role}), {code: 'FORBIDDEN'});
    assert.throws(() => update(m, row, {}, row.version + 1), {code: 'CONFLICT'});
    assert.deepEqual(snapshot(), before); assert.equal(afterCalls, 0);
    const foreign = repo.create(m.entity, {name: 'Foreign', [m.field]: m.from, ready: 'yes'}, {id:'other', role:'operator'});
    const foreignBefore = snapshot();
    assert.throws(() => update(m, foreign, {ownerId: actor.id}), {code: 'FORBIDDEN'});
    assert.deepEqual(snapshot(), foreignBefore);
  });
  for (const phase of ['beforeTransition', 'afterTransition']) {
    test(`${m.entity}: ${phase} failure rolls back row, audit, workflow and hook writes (independent SQLite readback)`, () => {
      const row = fixture(m); const before = snapshot();
      hooks[phase] = () => {
        db.prepare('INSERT INTO hook_effects VALUES (?,?)').run(row.id, phase);
        throw new Error(`injected ${phase} failure`);
      };
      assert.throws(() => update(m, row), new RegExp(`injected ${phase} failure`));
      assert.deepEqual(snapshot(), before);
    });
  }
}
