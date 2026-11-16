import test from 'node:test';
import assert from 'node:assert/strict';
import { register } from 'node:module';
import { mkdtempSync } from 'node:fs';
import { tmpdir } from 'node:os';
import path from 'node:path';
import { DatabaseSync } from 'node:sqlite';

register('../packages/forge/tests/adapter-resolver.mjs', import.meta.url);
process.env.APP_DATA_DIR = mkdtempSync(path.join(tmpdir(), 'write-lifecycle-hooks-'));
delete process.env.VITEST;
const base = '../packages/shared/ProviderAdapters/local-sqlite/server/manus-domain/';
const { domainPlan } = await import(`${base}plan.ts`);
const models = [
  { entity: 'StockLot', field: 'units', initial: 37, updated: 61 },
  { entity: 'RoomBooking', field: 'nights', initial: 5, updated: 8 },
];
domainPlan.entities = models.map(({ entity, field }) => ({ name: entity, label: entity, primaryField: 'name',
  fields: [{ name: 'name', sourceType: 'text', logicalType: 'string', nullable: false },
    { name: field, sourceType: 'number', logicalType: 'number', min: 0 }] }));
domainPlan.stateMachines = [];
domainPlan.policies = [{ kind: 'role', id: 'admin', definition: { access: '*' } },
  { kind: 'role', id: 'member', definition: { entities: Object.fromEntries(models.map(({entity}) =>
    [entity, { read: 'owner', create: true, update: 'owner', delete: 'owner' }])) } }];
const { businessRules } = await import(`${base}business-rules.ts`);
const { domainDatabase: db } = await import(`${base}database.ts`);
const { domainRepository: repo } = await import(`${base}repository.ts`);
db.exec('CREATE TABLE hook_effects (entity TEXT, source TEXT, kind TEXT, before_value REAL, after_value REAL)');
const actor = { id: 'worker-a', role: 'member', tenantId: 'tenant-a' };
const other = { id: 'worker-b', role: 'member', tenantId: 'tenant-b' };
function reread(entity, id) {
  const connection = new DatabaseSync(path.join(process.env.APP_DATA_DIR, 'app.sqlite'));
  try {
    return connection.prepare('SELECT * FROM manus_records WHERE entity=? AND id=?').get(entity, id);
  } finally { connection.close(); }
}
const effectCount = () => {
  const connection = new DatabaseSync(path.join(process.env.APP_DATA_DIR, 'app.sqlite'));
  try { return Number(connection.prepare('SELECT COUNT(*) AS count FROM hook_effects').get().count); }
  finally { connection.close(); }
};
function resetHooks() { delete businessRules.afterUpdate; delete businessRules.afterRemove; }

for (const model of models) {
  const { entity, field, initial, updated } = model;
  test(`${entity}: update has persisted new value, old context, actor; delete runs after deletion`, () => {
    resetHooks();
    const row = repo.create(entity, { name: `${entity}-normal`, [field]: initial }, actor);
    let calls = 0;
    businessRules.afterUpdate = (persisted, context) => {
      calls++;
      assert.equal(context.entity, entity);
      assert.equal(context.actor.id, actor.id);
      assert.equal(context.record[field], initial);
      assert.equal(context.record.version, row.version);
      assert.equal(persisted[field], updated);
      assert.equal(persisted.version, row.version + 1);
      assert.equal(JSON.parse(db.prepare('SELECT data FROM manus_records WHERE id=?').get(row.id).data)[field], updated);
      db.prepare('INSERT INTO hook_effects VALUES (?,?,?,?,?)').run(entity, row.id, 'update', context.record[field], persisted[field]);
    };
    const changed = repo.update(entity, row.id, { [field]: updated }, row.version, actor);
    assert.equal(calls, 1);
    assert.equal(JSON.parse(reread(entity, row.id).data)[field], updated);
    businessRules.afterRemove = (deleted, context) => {
      calls++;
      assert.equal(deleted[field], updated);
      assert.equal(context.record.id, deleted.id);
      assert.equal(context.actor.id, actor.id);
      assert.equal(db.prepare('SELECT id FROM manus_records WHERE id=?').get(row.id), undefined);
      db.prepare('INSERT INTO hook_effects VALUES (?,?,?,?,?)').run(entity, row.id, 'delete', deleted[field], null);
    };
    repo.remove(entity, row.id, changed.version, actor);
    assert.equal(calls, 2);
    assert.equal(reread(entity, row.id), undefined);
    assert.throws(() => repo.remove(entity, row.id, changed.version, actor), { code: 'NOT_FOUND' });
    assert.equal(calls, 2);
    resetHooks();
  });

  test(`${entity}: refusals never invoke after hooks or persist side effects`, () => {
    resetHooks();
    const row = repo.create(entity, { name: `${entity}-refusal`, [field]: initial }, actor);
    const before = reread(entity, row.id);
    let calls = 0;
    businessRules.afterUpdate = businessRules.afterRemove = () => { calls++; };
    for (const denied of [other, { id: 'unknown', role: 'none' }]) {
      assert.throws(() => repo.update(entity, row.id, { [field]: updated }, row.version, denied), { code: 'FORBIDDEN' });
      assert.throws(() => repo.remove(entity, row.id, row.version, denied), { code: 'FORBIDDEN' });
    }
    assert.throws(() => repo.update(entity, row.id, { [field]: updated }, row.version + 2, actor), { code: 'CONFLICT' });
    assert.throws(() => repo.remove(entity, row.id, row.version + 2, actor), { code: 'CONFLICT' });
    assert.throws(() => repo.update(entity, row.id, { [field]: -1 }, row.version, actor), { code: 'BAD_REQUEST' });
    assert.equal(calls, 0);
    assert.deepEqual(reread(entity, row.id), before);
    resetHooks();
  });

  for (const operation of ['update', 'remove']) test(`${entity}: ${operation} hook failure rolls back row, audit and secondary writes`, () => {
    resetHooks();
    const row = repo.create(entity, { name: `${entity}-${operation}-rollback`, [field]: initial }, actor);
    const before = reread(entity, row.id), effects = effectCount();
    const audit = db.prepare('SELECT COUNT(*) AS count FROM manus_audit').get().count;
    businessRules[operation === 'update' ? 'afterUpdate' : 'afterRemove'] = () => {
      db.prepare('INSERT INTO hook_effects VALUES (?,?,?,?,?)').run(entity, row.id, operation, initial, updated);
      throw new Error('injected hook failure');
    };
    assert.throws(() => operation === 'update'
      ? repo.update(entity, row.id, { [field]: updated }, row.version, actor)
      : repo.remove(entity, row.id, row.version, actor), /injected hook failure/);
    assert.deepEqual(reread(entity, row.id), before);
    assert.equal(effectCount(), effects);
    assert.equal(db.prepare('SELECT COUNT(*) AS count FROM manus_audit').get().count, audit);
    resetHooks();
  });
}

test('no hooks: ordinary writes remain unchanged', () => {
  resetHooks();
  const before = effectCount();
  const row = repo.create('StockLot', { name: 'no-hook', units: 12 }, actor);
  const changed = repo.update('StockLot', row.id, { units: 29 }, row.version, actor);
  assert.equal(JSON.parse(reread('StockLot', row.id).data).units, 29);
  repo.remove('StockLot', row.id, changed.version, actor);
  assert.equal(reread('StockLot', row.id), undefined);
  assert.equal(effectCount(), before);
});

for (const operation of ['update', 'remove']) test(`${operation}: async hooks are rejected without starting or committing`, () => {
  resetHooks();
  const row = repo.create('RoomBooking', { name: `async-${operation}`, nights: 3 }, actor);
  const before = reread('RoomBooking', row.id);
  let started = false;
  businessRules[operation === 'update' ? 'afterUpdate' : 'afterRemove'] = async () => { started = true; };
  assert.throws(() => operation === 'update'
    ? repo.update('RoomBooking', row.id, { nights: 9 }, row.version, actor)
    : repo.remove('RoomBooking', row.id, row.version, actor), /synchronous/);
  assert.equal(started, false);
  assert.deepEqual(reread('RoomBooking', row.id), before);
  resetHooks();
});

for (const operation of ['update', 'remove']) test(`${operation}: returned thenable refuses success and rolls back synchronous effects`, () => {
  resetHooks();
  const row = repo.create('StockLot', { name: `thenable-${operation}`, units: 17 }, actor);
  const before = reread('StockLot', row.id), effects = effectCount();
  businessRules[operation === 'update' ? 'afterUpdate' : 'afterRemove'] = () => {
    db.prepare('INSERT INTO hook_effects VALUES (?,?,?,?,?)').run('StockLot', row.id, operation, 17, 23);
    return Promise.reject(new Error('invalid asynchronous rule'));
  };
  assert.throws(() => operation === 'update'
    ? repo.update('StockLot', row.id, { units: 23 }, row.version, actor)
    : repo.remove('StockLot', row.id, row.version, actor), /synchronous/);
  assert.deepEqual(reread('StockLot', row.id), before);
  assert.equal(effectCount(), effects);
  resetHooks();
});

for (const operation of ['update', 'remove']) test(`${operation}: rejecting a lazy thenable never starts its effects after rollback`, async () => {
  resetHooks();
  const row = repo.create('StockLot', { name: `lazy-${operation}`, units: 43 }, actor);
  const before = reread('StockLot', row.id), effects = effectCount();
  let started = false;
  businessRules[operation === 'update' ? 'afterUpdate' : 'afterRemove'] = () => ({
    then(resolve) {
      started = true;
      db.prepare('INSERT INTO hook_effects VALUES (?,?,?,?,?)').run('StockLot', row.id, operation, 43, 67);
      resolve();
    },
  });
  assert.throws(() => operation === 'update'
    ? repo.update('StockLot', row.id, { units: 67 }, row.version, actor)
    : repo.remove('StockLot', row.id, row.version, actor), /synchronous/);
  assert.equal(started, false);
  assert.deepEqual(reread('StockLot', row.id), before);
  assert.equal(effectCount(), effects);
  await new Promise(resolve => setImmediate(resolve));
  assert.equal(started, false, 'refusal must not start lazy asynchronous work after rollback');
  assert.equal(effectCount(), effects);
  assert.deepEqual(reread('StockLot', row.id), before);
  resetHooks();
});
