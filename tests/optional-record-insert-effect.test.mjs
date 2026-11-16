import test from 'node:test';
import assert from 'node:assert/strict';
import { register } from 'node:module';
import { mkdtempSync } from 'node:fs';
import { tmpdir } from 'node:os';
import path from 'node:path';
import { DatabaseSync } from 'node:sqlite';
register('../packages/forge/tests/adapter-resolver.mjs', import.meta.url);
process.env.APP_DATA_DIR = mkdtempSync(path.join(tmpdir(), 'optional-insert-'));
delete process.env.VITEST;
const base = '../packages/shared/ProviderAdapters/local-sqlite/server/manus-domain/';
const { domainPlan } = await import(`${base}plan.ts`);
const models = [['StockLot', 'StockMovement'], ['RoomBooking', 'BookingJournal']];
domainPlan.entities = models.flat().map(name => ({ name, label: name, primaryField: 'name', fields: [
  { name: 'name', sourceType: 'text', logicalType: 'string', nullable: false },
  { name: 'units', sourceType: 'number', logicalType: 'number', min: 0 },
]}));
domainPlan.stateMachines = [];
domainPlan.policies = [{ kind: 'role', id: 'admin', definition: { access: '*' } }];
domainPlan.workflows = [];
const { domainDatabase: db } = await import(`${base}database.ts`);
const { domainRepository: repo } = await import(`${base}repository.ts`);
const actor = { id: 'operator', role: 'admin' };
const { executeInsertEffect } = await import(`${base}database-effect.ts`);
const { businessRules } = await import(`${base}business-rules.ts`);
const { assertCommandReferences } = await import('../packages/forge/scripts/lib/contract-commands.mjs');
const originalPrepare = db.prepare.bind(db);
let faultTarget;
db.prepare = sql => {
  const statement = originalPrepare(sql);
  if (/^INSERT INTO manus_records /.test(sql.trim())) {
    const originalRun = statement.run.bind(statement);
    statement.run = (...args) => {
      if (args[0] !== faultTarget) return originalRun(...args);
      db.exec('PRAGMA query_only=ON');
      try { return originalRun(...args); }
      finally { db.exec('PRAGMA query_only=OFF'); }
    };
  }
  return statement;
};
function count(entity) {
  const reader = new DatabaseSync(path.join(process.env.APP_DATA_DIR, 'app.sqlite'));
  try { return Number(reader.prepare('SELECT count(*) AS n FROM manus_records WHERE entity=?').get(entity).n); }
  finally { reader.close(); }
}

test('contract accepts only create_record with the exact opt-in spelling', () => {
  for (const step of [
    { type: 'create_record', onInsertError: 'ignore' },
    { type: 'create_record', onInsertError: null },
    { type: 'update_record', onInsertError: 'log_and_continue' },
  ]) assert.throws(() => assertCommandReferences([], [{ id: 'bad', steps: [step] }]), /onInsertError/);
});

test('authored replacement rolls back old deletion and helper writes, but commits primary update', () => {
  domainPlan.workflows = [];
  const source = repo.create('StockLot', { name: 'source', units: 31 }, actor);
  const old = repo.create('StockMovement', { name: 'old', units: 31 }, actor);
  const targets = count('StockMovement'), helpers = count('BookingJournal');
  const logs = [], log = console.error; console.error = (...args) => logs.push(args);
  businessRules.afterUpdate = (record, context) => {
    if (context.entity !== 'StockLot') return;
    const result = executeInsertEffect({ entity: 'StockMovement', sourceEntity: 'StockLot', sourceId: record.id, effect: 'replace' }, () => {
      repo.remove('StockMovement', old.id, old.version, actor);
      repo.create('BookingJournal', { name: 'helper', units: 47 }, actor);
      return repo.create('StockMovement', { name: 'replacement', units: 47 }, actor);
    });
    assert.deepEqual(result, { status: 'failed', failure: { entity: 'StockMovement', code: 8 } });
  };
  faultTarget = 'StockMovement';
  try {
    const result = repo.update('StockLot', source.id, { units: 47 }, source.version, actor);
    assert.equal(result.units, 47);
    assert.equal(count('StockMovement'), targets);
    assert.equal(repo.get('StockMovement', old.id, actor).units, 31);
    assert.equal(count('BookingJournal'), helpers);
    assert.equal(logs.length, 1);
  } finally { faultTarget = undefined; console.error = log; delete businessRules.afterUpdate; }
});

test('unbranded errors, async callback and lazy thenable cannot be continued', () => {
  const context = { entity: 'StockMovement', sourceEntity: 'StockLot', sourceId: 'opaque', effect: 'probe' };
  let started = false;
  db.exec('BEGIN');
  try {
    const fake = Object.assign(new Error('fake'), { code: 'ERR_SQLITE_ERROR', errcode: 8 });
    assert.throws(() => executeInsertEffect(context, () => { throw fake; }), error => error === fake);
    assert.throws(() => executeInsertEffect(context, async () => { started = true; }), /synchronous/);
    assert.equal(started, false);
    assert.throws(() => executeInsertEffect(context, () => ({ then() { started = true; } })), /synchronous/);
    assert.equal(started, false);
  } finally { db.exec('ROLLBACK'); }
});

test('later required failure rolls back primary despite earlier optional failure', () => {
  domainPlan.workflows = [{ id: 'multi', definition: {}, trigger: { type: 'record_created', entity: 'StockLot' }, steps: [
    { type: 'create_record', entity: 'StockMovement', values: { name: 'optional', units: 3 }, onInsertError: 'log_and_continue' },
    { type: 'create_record', entity: 'BookingJournal', values: {} },
  ] }];
  const sources = count('StockLot'), targets = count('StockMovement');
  const log = console.error; console.error = () => {};
  faultTarget = 'StockMovement';
  try {
    assert.throws(() => repo.create('StockLot', { name: 'required-failure', units: 3 }, actor), /required/);
    assert.equal(count('StockLot'), sources);
    assert.equal(count('StockMovement'), targets);
  } finally { faultTarget = undefined; console.error = log; }
});
for (const [source, target] of models) {
  for (const opted of [false, true]) test(`${source}: real native readonly insert, opt-in=${opted}`, () => {
    domainPlan.workflows = [{ id: 'effect', definition: {}, trigger: { type: 'record_created', entity: source },
      steps: [{ type: 'create_record', entity: target, values: { name: '$record.name', units: '$record.units' }, ...(opted ? { onInsertError: 'log_and_continue' } : {}) }] }];
    const before = count(source), targets = count(target), logs = [];
    const log = console.error; console.error = (...args) => logs.push(args);
    faultTarget = target;
    try {
      if (opted) assert.doesNotThrow(() => repo.create(source, { name: 'secret-value', units: 17 }, actor));
      else assert.throws(() => repo.create(source, { name: 'secret-value', units: 17 }, actor), e => e.code === 'ERR_SQLITE_ERROR' && e.errcode === 8);
      assert.equal(count(source), before + Number(opted));
      assert.equal(count(target), targets);
      assert.equal(logs.length, Number(opted));
      assert.equal(JSON.stringify(logs).includes('secret-value'), false);
    } finally { faultTarget = undefined; console.error = log; }
  });
  test(`${source}: opted-in success and native business trigger rejection`, () => {
    const before = count(target);
    repo.create(source, { name: 'normal', units: 23 }, actor);
    assert.equal(count(target), before + 1);
    db.exec(`CREATE TEMP TRIGGER reject_insert BEFORE INSERT ON manus_records WHEN NEW.entity='${target}' BEGIN SELECT RAISE(ABORT, 'business refusal'); END`);
    const sources = count(source);
    try {
      assert.throws(() => repo.create(source, { name: 'refused', units: 29 }, actor), e => e.errcode === 1811);
      assert.equal(count(source), sources);
      assert.equal(count(target), before + 1);
    } finally { db.exec('DROP TRIGGER reject_insert'); }
  });
}

for (const [source, target] of models) for (const entry of ['transition', 'update', 'action']) {
  test(`${source}: ${entry} continues only opted-in target storage failure`, () => {
    const entity = domainPlan.entities.find(e => e.name === source);
    entity.stateField = 'status';
    if (!entity.fields.some(f => f.name === 'status')) entity.fields.push({ name: 'status', sourceType: 'text', logicalType: 'string', nullable: true });
    domainPlan.stateMachines = [{ entity: source, field: 'status', states: [{ value: 'open' }, { value: 'closed' }],
      transitions: [{ from: ['open'], to: 'closed', allowedRoles: ['admin'] }] }];
    domainPlan.workflows = [];
    const row = repo.create(source, { name: entry, units: 59, status: 'open' }, actor);
    const step = { type: 'create_record', entity: target, values: { name: entry, units: 59 }, onInsertError: 'log_and_continue' };
    domainPlan.workflows = [{ id: 'move', definition: {},
      trigger: { type: entry === 'action' ? 'record_command' : 'record_transitioned', entity: source, field: 'status', to: 'closed' },
      steps: entry === 'action' ? [{ type: 'set_state', field: 'status', to: 'closed' }, step] : [step] }];
    domainPlan.actions = [{ id: 'close', entity: source, definition: { kind: 'command' }, workflows: ['move'] }];
    const before = count(target), log = console.error; console.error = () => {};
    faultTarget = target;
    try {
      if (entry === 'transition') repo.transition(source, row.id, 'closed', row.version, actor);
      else if (entry === 'update') repo.update(source, row.id, { status: 'closed' }, row.version, actor);
      else repo.runAction(source, row.id, 'close', row.version, actor);
      assert.equal(repo.get(source, row.id, actor).status, 'closed');
      assert.equal(count(target), before);
    } finally { faultTarget = undefined; console.error = log; }
  });
}

test('target audit failure is blocking, even when its native code is physical storage', () => {
  domainPlan.workflows = [];
  const before = count('StockMovement');
  const prepare = db.prepare;
  db.prepare = sql => {
    const stmt = prepare(sql);
    if (/INSERT INTO manus_audit/.test(sql)) {
      const run = stmt.run.bind(stmt);
      stmt.run = (...args) => {
        db.exec('PRAGMA query_only=ON');
        try { return run(...args); } finally { db.exec('PRAGMA query_only=OFF'); }
      };
    }
    return stmt;
  };
  db.exec('BEGIN');
  try {
    assert.throws(() => executeInsertEffect({ entity: 'StockMovement', sourceEntity: 'StockLot', sourceId: 'audit', effect: 'audit' },
      () => repo.create('StockMovement', { name: 'audit', units: 61 }, actor)), e => e.errcode === 8);
    assert.equal(count('StockMovement'), before);
  } finally { db.exec('ROLLBACK'); db.prepare = prepare; }
});

for (const command of ['ROLLBACK TO', 'RELEASE']) test(`${command} failure refuses partial success`, () => {
  domainPlan.workflows = [];
  const exec = db.exec.bind(db), marker = new Error('savepoint restoration failed');
  db.exec = sql => { if (sql.startsWith(command)) throw marker; return exec(sql); };
  db.exec('BEGIN'); faultTarget = 'StockMovement';
  try {
    assert.throws(() => executeInsertEffect({ entity: 'StockMovement', sourceEntity: 'StockLot', sourceId: 'rollback', effect: 'rollback' },
      () => repo.create('StockMovement', { name: 'rollback', units: 67 }, actor)), e => e === marker);
  } finally { faultTarget = undefined; db.exec = exec; db.exec('ROLLBACK'); }
});

function snapshot() {
  const reader = new DatabaseSync(path.join(process.env.APP_DATA_DIR, 'app.sqlite'));
  try { return Object.fromEntries(['manus_records', 'manus_audit', 'manus_autonumber_reservations'].map(table =>
    [table, reader.prepare(`SELECT * FROM ${table} ORDER BY rowid`).all()])); }
  finally { reader.close(); }
}

test('default failure preserves complete persistent snapshot, opt-in removes target numbering/audit only', () => {
  domainPlan.workflows = []; domainPlan.stateMachines = [];
  const target = domainPlan.entities.find(e => e.name === 'BookingJournal');
  target.fields.push({ name: 'serial', sourceType: 'autonumber', logicalType: 'string', nullable: true,
    autonumberFormat: { prefix: 'JRN', padding: 4 } });
  const workflow = { id: 'numbered', definition: {}, trigger: { type: 'record_created', entity: 'RoomBooking' },
    steps: [{ type: 'create_record', entity: target.name, values: { name: 'numbered', units: 79 } }] };
  domainPlan.workflows = [workflow];
  const before = snapshot();
  faultTarget = target.name;
  const log = console.error; console.error = () => {};
  try {
    assert.throws(() => repo.create('RoomBooking', { name: 'strict-numbering', units: 79 }, actor), e => e.errcode === 8);
    assert.deepEqual(snapshot(), before);
    workflow.steps[0].onInsertError = 'log_and_continue';
    const row = repo.create('RoomBooking', { name: 'optional-numbering', units: 83 }, actor);
    const after = snapshot();
    assert.deepEqual(after.manus_autonumber_reservations, before.manus_autonumber_reservations);
    assert.deepEqual(after.manus_records.filter(r => r.id !== row.id), before.manus_records);
    assert.deepEqual(after.manus_audit.filter(r => r.record_id !== row.id), before.manus_audit);
  } finally { faultTarget = undefined; console.error = log; }
});

test('normal business refusals cannot be hidden by an optional effect', async () => {
  const { DomainRepositoryError } = await import(`${base}error.ts`);
  const context = { entity: 'StockMovement', sourceEntity: 'StockLot', sourceId: 'refusals', effect: 'refusal' };
  db.exec('BEGIN');
  try {
    for (const code of ['BAD_REQUEST', 'FORBIDDEN', 'CONFLICT', 'NOT_FOUND', 'INTERNAL_SERVER_ERROR']) {
      const error = new DomainRepositoryError(code, 'business refusal');
      assert.throws(() => executeInsertEffect(context, () => { throw error; }), e => e === error);
    }
    assert.throws(() => executeInsertEffect(context, () => repo.create('StockMovement', { name: 'invalid', units: -1 }, actor)), /units 不能小于 0/);
  } finally { db.exec('ROLLBACK'); }
});

test('lost outer transaction cannot be reported as an applied effect', () => {
  db.exec('BEGIN');
  assert.throws(() => executeInsertEffect({ entity: 'StockMovement', sourceEntity: 'StockLot', sourceId: 'lost', effect: 'lost' }, () => {
    db.exec('ROLLBACK');
  }), /lost its transaction/);
  assert.equal(db.isTransaction, false);
});
