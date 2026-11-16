import test from 'node:test';
import assert from 'node:assert/strict';
import { register } from 'node:module';
import { mkdtempSync } from 'node:fs';
import { tmpdir } from 'node:os';
import path from 'node:path';
import { DatabaseSync } from 'node:sqlite';

register('../packages/forge/tests/adapter-resolver.mjs', import.meta.url);
const adapter = '../packages/shared/ProviderAdapters/local-sqlite/server/manus-domain/';
const { fieldValueProblem } = await import(`${adapter}field-values.ts`);
const date = { name: 'scheduledOn', label: 'Scheduled day', logicalType: 'date', sourceType: 'date' };
const time = { ...date, logicalType: 'time', sourceType: 'time' };
const datetime = { ...date, logicalType: 'datetime', sourceType: 'datetime' };

test('rejects nonexistent Gregorian dates across month and century boundaries', () => {
  for (const invalid of ['2027-02-30', '2026-02-29', '1900-02-29', '2100-02-29',
    '2028-02-30', '2026-04-31', '2026-06-31', '2026-09-31', '2026-11-31',
    '2026-00-03', '2026-13-03', '2026-01-00', '2026-01-32']) {
    assert.ok(fieldValueProblem(date, invalid), invalid);
  }
});

test('retains valid leap days, calendar edges, zoned and local datetime inputs', () => {
  for (const valid of ['2000-02-29', '2028-02-29', '2026-04-30', '2026-12-31',
    '0096-02-29', '0000-02-29', '+010000-02-29',
    '2028-02-29T00:01:02.123Z', '2028-02-29T23:59:59+14:00',
    '2028-02-29T00:00:00-12:00', '2028-02-29T12:34', '2028-02-29 12:34:56']) {
    assert.equal(fieldValueProblem(datetime, valid), null, valid);
  }
  for (const valid of [0, -86400000, 1788357503603, 8640000000000000]) {
    assert.equal(fieldValueProblem(datetime, valid), null, String(valid));
  }
});

test('does not accept JS parser rollover, coercions or incomplete calendar values', () => {
  for (const invalid of ['2027-02-30T12:00:00Z', '2027-04-31T00:30:00+03:00',
    '2027-02-30 12:00:00', '2026-01-01T24:00:00Z', '2026-01-01T23:60:00Z',
    '2026-01-01T23:59:60Z', '2026-01-01T00:00:00+24:00',
    '-000000-02-29', '-000000-01-01T12:00:00Z',
    '2026', '2026-02', '1', '02/30/2027', true, [], {}, Infinity, 8640000000000001]) {
    assert.ok(fieldValueProblem(datetime, invalid), JSON.stringify(invalid));
  }
});

test('clock time validates ranges while retaining existing short-hour forms', () => {
  for (const valid of ['0:00', '9:07', '23:59', '09:07:59']) assert.equal(fieldValueProblem(time, valid), null, valid);
  for (const invalid of ['24:00', '99:10', '12:60', '12:30:60', '-1:30', '1:2', true]) {
    assert.ok(fieldValueProblem(time, invalid), String(invalid));
  }
});

test('calendar year sign rules apply to every calendar type', () => {
  for (const logicalType of ['date', 'datetime', 'timestamp']) {
    const field = { ...date, logicalType, sourceType: logicalType };
    for (const suffix of ['-01-01', '-02-29', '-12-31T23:59:59+14:00']) {
      assert.ok(fieldValueProblem(field, `-000000${suffix}`));
      for (const year of ['0000', '+000000', '+000004', '-000004']) {
        assert.equal(fieldValueProblem(field, year + suffix), null, year + suffix);
      }
    }
  }
});

test('all month-end successors over a Gregorian 400-year cycle are refused', () => {
  for (let year = 2000; year < 2400; year++) for (let month = 1; month <= 12; month++) {
    // Independent calendar oracle: obtain the UTC last day, never use the validator.
    const last = new Date(Date.UTC(year, month, 0)).getUTCDate();
    const prefix = `${year}-${String(month).padStart(2, '0')}-`;
    assert.equal(fieldValueProblem(date, prefix + last), null, prefix + last);
    assert.ok(fieldValueProblem(date, prefix + (last + 1)), prefix + (last + 1));
  }
});

test('non-date fields and optional empty dates do not acquire calendar restrictions', () => {
  for (const value of [null, undefined, '']) assert.equal(fieldValueProblem(date, value), null);
  const text = { ...date, logicalType: 'string', sourceType: 'text' };
  assert.equal(fieldValueProblem(text, '2027-02-30'), null);
});

test('two renamed business models reject invalid creates/updates before disk or hooks change', async () => {
  const directory = mkdtempSync(path.join(tmpdir(), 'calendar-validation-'));
  process.env.APP_DATA_DIR = directory;
  delete process.env.VITEST;
  const { domainPlan } = await import(`${adapter}plan.ts`);
  domainPlan.entities = ['Delivery', 'Inspection'].map(name => ({ name, label: name, primaryField: 'title',
    fields: [{ name: 'title', logicalType: 'string', sourceType: 'text', nullable: false },
      { ...date, name: name === 'Delivery' ? 'deliveredOn' : 'inspectedOn', nullable: false },
      { name: 'secret', logicalType: 'string', sensitive: true, nullable: true },
      { name: 'limit', logicalType: 'number', min: 0, max: 100, nullable: true },
      { name: 'used', logicalType: 'number', nullable: true }] }));
  domainPlan.stateMachines = [];
  domainPlan.policies = [{ kind: 'role', id: 'operator', definition: { access: '*' } }];
  for (const entity of domainPlan.entities) domainPlan.policies.push({ kind: 'rule', id: `${entity.name}-capacity`,
    definition: { type: 'validation', entity: entity.name, effect: { refuse: 'record.used > record.limit', message: 'capacity exceeded' } } });
  const { businessRules } = await import(`${adapter}business-rules.ts`);
  const { domainRepository: repo } = await import(`${adapter}repository.ts`);
  const actor = { id: 'calendar-operator', role: 'operator' };
  let hooks = 0;
  businessRules.afterUpdate = () => { hooks++; };
  const connection = new DatabaseSync(path.join(directory, 'app.sqlite'));
  try {
    for (const entity of domainPlan.entities) {
      const field = entity.fields[1].name;
      const row = repo.create(entity.name, { title: entity.name, [field]: '2028-02-29' }, actor);
      const before = connection.prepare('SELECT * FROM manus_records WHERE entity=? AND id=?').get(entity.name, row.id);
      assert.throws(() => repo.update(entity.name, row.id, { [field]: '2100-02-29' }, row.version, actor),
        error => error.code === 'BAD_REQUEST' && error.field === field);
      assert.deepEqual(connection.prepare('SELECT * FROM manus_records WHERE entity=? AND id=?').get(entity.name, row.id), before);
      assert.throws(() => repo.create(entity.name, { title: 'invalid', [field]: '2032-04-31' }, actor), { code: 'BAD_REQUEST' });
      assert.equal(repo.list(entity.name, actor).length, 1);
      assert.equal(hooks, 0);
    }
    for (const entity of domainPlan.entities) {
      const field = entity.fields[1].name;
      for (const legacy of ['02/28/2029', '2029-02-30']) {
        const row = repo.create(entity.name, { title: 'legacy', [field]: '2029-02-28' }, actor);
        connection.prepare('UPDATE manus_records SET data = ? WHERE entity=? AND id=?')
          .run(JSON.stringify({ title: 'legacy', [field]: legacy, secret: 'keep-me', limit: 10, used: 5 }), entity.name, row.id);
        const before = connection.prepare('SELECT * FROM manus_records WHERE entity=? AND id=?').get(entity.name, row.id);
        const priorAudit = connection.prepare('SELECT * FROM manus_audit ORDER BY id').all();
        const priorHooks = hooks;
        for (const change of [{ title: 'unrelated' }, { [field]: '2030-02-30' },
          { [field]: '2029-02-28', limit: -1 }, { [field]: '2029-02-28', used: 11 }]) {
          assert.throws(() => repo.update(entity.name, row.id, change, row.version, actor), { code: 'BAD_REQUEST' });
          assert.deepEqual(connection.prepare('SELECT * FROM manus_records WHERE entity=? AND id=?').get(entity.name, row.id), before);
          assert.equal(hooks, priorHooks);
          assert.deepEqual(connection.prepare('SELECT * FROM manus_audit ORDER BY id').all(), priorAudit);
        }
        assert.throws(() => repo.update(entity.name, row.id, { [field]: '2029-02-28' }, row.version, { ...actor, role: 'unknown' }), { code: 'FORBIDDEN' });
        const repaired = repo.update(entity.name, row.id, { [field]: '2029-02-28', secret: '', ignored: 'unknown' }, row.version, actor);
        assert.throws(() => repo.update(entity.name, row.id, { [field]: '2029-03-01' }, row.version, actor), { code: 'CONFLICT' });
        assert.equal(repaired[field], '2029-02-28');
        assert.equal(repaired.version, row.version + 1);
        assert.equal(hooks, priorHooks + 1);
        const stored = JSON.parse(connection.prepare('SELECT data FROM manus_records WHERE entity=? AND id=?').get(entity.name, row.id).data);
        assert.equal(stored.secret, 'keep-me');
        assert.equal(stored.ignored, undefined);
      }
    }
  } finally { connection.close(); delete businessRules.afterUpdate; }
});
