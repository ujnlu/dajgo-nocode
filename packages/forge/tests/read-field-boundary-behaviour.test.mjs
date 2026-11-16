import assert from 'node:assert/strict';
import test from 'node:test';
import { register } from 'node:module';
import { mkdtemp, rm } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import path from 'node:path';
import { compileDomainPlan } from '../../shared/scripts/domain-plan.mjs';

const adapter = new URL('../../shared/ProviderAdapters/local-sqlite/server/manus-domain/', import.meta.url);
const admin = { id: 'admin', role: 'admin' };
const reader = { id: 'reader', role: 'reader' };
const entities = [];
const permissions = {};
const roles = { admin: { access: '*' }, reader: { entities: permissions }, denied: { entities: {} } };
const documents = ['PlainDocument', 'RollupDocument'];
const credentials = [
  { name: 'password', label: 'Password', sensitive: true },
  { name: 'loginPasscode', label: 'Login passcode' },
  { name: 'pwd', label: 'Credential' },
  { name: 'credential', label: '登录口令' },
  { name: 'credential', label: '密碼' },
  { name: 'loginPasscode', label: 'Login passcode', aggregated: true },
];

for (const name of documents) {
  const aggregated = name === 'RollupDocument';
  entities.push({ name, primaryField: 'title', fields: [
    { name: 'title', type: 'text', required: true },
    { name: 'secret', type: 'text', sensitive: true },
    { name: 'internalCost', type: 'number' },
    { name: 'quantity', type: 'number' },
    { name: 'unitPrice', type: 'number' },
    { name: 'total', type: 'number', formula: 'quantity * unitPrice' },
    ...(aggregated ? [
      { name: 'lineCount', type: 'number', rollup: { entity: 'Line', via: 'parent', aggregate: 'count' } },
      { name: 'lineValue', type: 'number', formula: 'lineCount * unitPrice' },
    ] : []),
  ] });
  permissions[name] = { read: true, create: true, update: true,
    readFields: ['title', 'total', ...(aggregated ? ['lineCount', 'lineValue'] : [])] };
}
entities.push({ name: 'Line', primaryField: 'title', fields: [
  { name: 'title', type: 'text' }, { name: 'parent', type: 'relation', relationEntity: 'RollupDocument' },
] });
credentials.forEach((field, index) => {
  const name = `Account${index}`;
  const { aggregated, ...credential } = field;
  entities.push({ name, primaryField: 'name', fields: [
    { name: 'name', type: 'text', required: true }, { name: 'email', type: 'email', required: true },
    { ...credential, type: 'text', required: true },
    ...(aggregated ? [{ name: 'eventCount', type: 'number',
      rollup: { entity: 'LoginEvent', via: 'account', aggregate: 'count' } }] : []),
  ] });
  roles[`account${index}`] = { subject: { entity: name }, entities: { [name]: { read: true } } };
  if (aggregated) entities.push({ name: 'LoginEvent', primaryField: 'title', fields: [
    { name: 'title', type: 'text' }, { name: 'account', type: 'relation', relationEntity: name },
  ] });
});
entities.push({ name: 'NonAccount', primaryField: 'name', fields: [
  { name: 'name', type: 'text' }, { name: 'loginPasscode', type: 'text' },
] });
const compiled = compileDomainPlan({ app: { entities, roles: { roles },
  queries: documents.flatMap(source => [
    { id: `query-${source}`, source },
    { id: `filtered-${source}`, source, where: 'internalCost == 73',
      sort: [{ field: 'quantity', dir: 'desc' }],
      measures: [{ id: 'visibleTotal', field: 'total', aggregate: 'sum' },
        { id: 'hiddenCost', field: 'internalCost', aggregate: 'sum' }] },
  ]),
} });

let repository, database, signIn, plan, scratch;
test.before(async () => {
  scratch = await mkdtemp(path.join(tmpdir(), 'read-field-boundary-'));
  process.env.APP_DATA_DIR = scratch;
  process.env.MANUS_INITIAL_DATA = '0';
  process.env.MANUS_OUTBOX_SWEEP = '0';
  register('./adapter-resolver.mjs', import.meta.url);
  ({ domainPlan: plan } = await import(new URL('plan.ts', adapter)));
  // This process owns its fixture. The actual repository, grants, formulas and DB run unchanged.
  Object.assign(plan, compiled);
  ({ domainRepository: repository } = await import(new URL('repository.ts', adapter)));
  ({ domainDatabase: database } = await import(new URL('database.ts', adapter)));
  ({ resolveAccountSignIn: signIn } = await import(new URL('account-sign-in.ts', adapter)));
});
test.beforeEach(() => {
  database.exec('DELETE FROM manus_records; DELETE FROM manus_audit;');
});
test.after(async () => {
  database?.close();
  if (scratch) await rm(scratch, { recursive: true, force: true });
});

function createDocument(entity, actor = admin) {
  return repository.create(entity, {
    title: 'Visible document', secret: 'synthetic-private-key', internalCost: 73, quantity: 3, unitPrice: 7,
  }, actor);
}
function assertPublic(row, actor) {
  assert.equal(Object.hasOwn(row, 'secret'), false, 'a sensitive field escaped the response boundary');
  assert.equal(row.total, 21, 'formula must use stored operands before field projection');
  assert.ok(row.id);
  assert.equal(typeof row.version, 'number');
  assert.equal(row._canUpdate, true);
  if (actor === reader) {
    for (const field of ['internalCost', 'quantity', 'unitPrice']) {
      assert.equal(Object.hasOwn(row, field), false, `${field} is outside readFields`);
    }
  } else assert.equal(row.internalCost, 73, 'an authorized non-sensitive field must remain readable');
}

for (const entity of documents) {
  for (const endpoint of ['create', 'list', 'get', 'update']) {
    test(`${entity}: ${endpoint} filters secrets and actor-specific fields`, () => {
      for (const actor of [admin, reader]) {
        const created = createDocument(entity, actor);
        const row = endpoint === 'create' ? created
          : endpoint === 'list' ? repository.list(entity, actor).find(row => row.id === created.id)
          : endpoint === 'get' ? repository.get(entity, created.id, actor)
          : repository.update(entity, created.id, { title: 'Renamed' }, created.version, actor);
        assertPublic(row, actor);
      }
    });
  }
  test(`${entity}: search cannot match hidden fields and denied roles are rejected`, () => {
    const row = createDocument(entity);
    assert.deepEqual(repository.list(entity, reader, 'synthetic-private-key', ['secret']), []);
    assert.deepEqual(repository.list(entity, reader, '73', ['internalCost']), []);
    assert.equal(repository.list(entity, reader, 'Visible', ['title']).length, 1);
    assert.throws(() => repository.list(entity, { id: 'denied', role: 'denied' }),
      { code: 'FORBIDDEN' });
    assert.throws(() => repository.get(entity, row.id, { id: 'denied', role: 'denied' }), /not allowed to read/iu);
  });
  test(`${entity}: declared queries use the same final field boundary`, () => {
    createDocument(entity);
    const result = repository.runQuery(`query-${entity}`, reader);
    assert.equal(result.records.length, 1);
    assertPublic(result.records[0], reader);
  });
  test(`${entity}: fixed query conditions use internal fields without exposing them`, () => {
    const first = createDocument(entity);
    const second = repository.create(entity, { title: 'Second visible document', secret: 'second-secret',
      internalCost: 73, quantity: 5, unitPrice: 7 }, admin);
    repository.create(entity, { title: 'Excluded', internalCost: 99, quantity: 9, unitPrice: 7 }, admin);
    const result = repository.runQuery(`filtered-${entity}`, reader);
    assert.deepEqual(result.records.map(row => row.id), [second.id, first.id],
      'trusted where/sort must run before internal operands are dropped');
    for (const row of result.records) {
      assert.equal(Object.hasOwn(row, 'secret'), false);
      assert.equal(Object.hasOwn(row, 'internalCost'), false);
      assert.equal(Object.hasOwn(row, 'quantity'), false);
    }
    assert.equal(result.measures.visibleTotal, 56);
    assert.equal(result.measures.hiddenCost, 0, 'measures must not reveal an unreadable operand');
    assert.equal(repository.runQuery(`filtered-${entity}`, admin).measures.hiddenCost, 146);
    assert.deepEqual(repository.runQuery(`filtered-${entity}`, reader, '73', ['internalCost']).records, []);
    assert.throws(() => repository.runQuery(`filtered-${entity}`, { id: 'denied', role: 'denied' }),
      { code: 'FORBIDDEN' });
  });
}

test('declared queries retain normalized lookup matching without searching hidden fields', () => {
  const entity = plan.entities.find(item => item.name === 'PlainDocument');
  const previous = entity.lookup;
  entity.lookup = { identityField: 'title', suffixLength: 3, fields: ['title', 'internalCost'] };
  try {
    const row = repository.create('PlainDocument', {
      title: 'ZX000123', internalCost: 739, quantity: 3, unitPrice: 7,
    }, admin);
    const result = repository.runQuery('query-PlainDocument', reader, '１２３');
    assert.deepEqual(result.records.map(item => item.id), [row.id]);
    assert.equal(Object.hasOwn(result.records[0], 'internalCost'), false);
    assert.deepEqual(repository.runQuery('query-PlainDocument', reader, '739').records, []);
  } finally {
    entity.lookup = previous;
  }
});

test('rollup and its dependent formula survive final projection', () => {
  const row = createDocument('RollupDocument');
  repository.create('Line', { title: 'Child', parent: row.id }, admin);
  for (const result of [repository.get('RollupDocument', row.id, reader), ...repository.list('RollupDocument', reader)]) {
    assertPublic(result, reader);
    assert.equal(result.lineCount, 1);
    assert.equal(result.lineValue, 7);
  }
});

function storedRows(entity) {
  return database.prepare('SELECT * FROM manus_records WHERE entity = ?').all(entity)
    .map(row => ({ ...JSON.parse(row.data), id: row.id, version: row.version,
      _ownerId: row.owner_id, _tenantId: row.tenant_id }));
}
function createAccount(index) {
  const entity = `Account${index}`;
  return repository.create(entity, { name: 'Account owner', email: 'owner@example.test',
    [credentials[index].name]: 'Original-pass-73' }, admin);
}
function assertCredentialHidden(row, field) {
  assert.equal(Object.hasOwn(row, field), false, 'login credential must never be read back');
  assert.equal(Object.hasOwn(row, '_initialPassword'), false, 'initial passcode is create-only');
}

credentials.forEach((field, index) => {
  const entity = `Account${index}`;
  test(`${entity}: ${field.label} is protected even when sensitive is omitted`, () => {
    const created = createAccount(index);
    assert.equal(created._initialPassword, 'Original-pass-73');
    assert.equal(Object.hasOwn(created, field.name), false, 'create exposes only the one-time handoff, never the stored hash');
    if (field.aggregated) assert.equal(created.eventCount, 0);
    assert.match(storedRows(entity)[0][field.name], /^scrypt-v1\$/u);
    const actor = signIn(plan, 'owner@example.test', 'Original-pass-73', storedRows);
    assert.ok(actor);
    assert.equal(actor.subjectId, created.id);
    for (const who of [admin, actor]) {
      assertCredentialHidden(repository.get(entity, created.id, who), field.name);
      assertCredentialHidden(repository.list(entity, who)[0], field.name);
    }
    const changed = repository.update(entity, created.id, { [field.name]: 'Replacement-pass-91' }, created.version, admin);
    assertCredentialHidden(changed, field.name);
    assert.equal(signIn(plan, 'owner@example.test', 'Original-pass-73', storedRows), null);
    assert.ok(signIn(plan, 'owner@example.test', 'Replacement-pass-91', storedRows));
  });
  test(`${entity}: blank edits retain the existing login credential`, () => {
    let current = createAccount(index);
    const original = storedRows(entity)[0][field.name];
    for (const value of ['', null, undefined]) {
      current = repository.update(entity, current.id, { name: 'Renamed', [field.name]: value }, current.version, admin);
      assert.equal(storedRows(entity)[0][field.name], original, 'blank edit erased the credential');
      assert.ok(signIn(plan, 'owner@example.test', 'Original-pass-73', storedRows));
    }
  });
});

test('a non-account field does not implicitly acquire login semantics', () => {
  const row = repository.create('NonAccount', { name: 'Not an account', loginPasscode: 'ordinary-value' }, admin);
  assert.equal(row.loginPasscode, 'ordinary-value');
  assert.equal(row._initialPassword, undefined);
  const updated = repository.update('NonAccount', row.id, { loginPasscode: '' }, row.version, admin);
  assert.equal(updated.loginPasscode, '');
});
