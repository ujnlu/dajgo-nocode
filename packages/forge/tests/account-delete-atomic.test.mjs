import assert from 'node:assert/strict';
import { fork } from 'node:child_process';
import { cp, mkdtemp, writeFile } from 'node:fs/promises';
import { register } from 'node:module';
import { tmpdir } from 'node:os';
import path from 'node:path';
import { fileURLToPath, pathToFileURL } from 'node:url';
import test from 'node:test';
import { compileDomainPlan } from '../../shared/scripts/domain-plan.mjs';

const adapter = fileURLToPath(new URL('../../shared/ProviderAdapters/local-sqlite/server/manus-domain', import.meta.url));
const resolver = new URL('./adapter-resolver.mjs', import.meta.url).href;
const actor = { id: 'operator', role: 'manager' };
let root, domainDatabase, domainRepository;
const children = new Set();

test.before(async () => {
  root = await mkdtemp(path.join(tmpdir(), 'protected-delete-'));
  await cp(adapter, path.join(root, 'server/manus-domain'), { recursive: true });
  await cp(fileURLToPath(new URL('../templates/web-db-user/shared', import.meta.url)), path.join(root, 'shared'), { recursive: true });
  await writeFile(path.join(root, 'package.json'), '{"type":"module"}');
  const plan = compileDomainPlan({ audience: 'tob', app: {
    id: 'protected-delete-test',
    entities: [{ name: 'Operator', label: 'Operator', primaryField: 'name', stateField: 'status', fields: [
      { name: 'name', type: 'text' }, { name: 'status', type: 'status', options: ['active', 'inactive'] },
      { name: 'level', type: 'text' },
      { name: 'email', type: 'email', required: true },
      { name: 'initialPassword', type: 'text', required: true },
    ] }],
    roles: { defaultRole: 'manager', roles: { manager: { access: '*', subject: { entity: 'Operator', roleField: 'level', protectLastActive: true } } } },
  } });
  await writeFile(path.join(root, 'server/manus-domain/plan.ts'), `export const domainPlan = ${JSON.stringify(plan)};`);
  process.env.APP_DATA_DIR = path.join(root, 'data');
  register(resolver, import.meta.url);
  ({ domainDatabase } = await import(pathToFileURL(path.join(root, 'server/manus-domain/database.ts'))));
  ({ domainRepository } = await import(pathToFileURL(path.join(root, 'server/manus-domain/repository.ts'))));
  await writeFile(path.join(root, 'delete-worker.mjs'), `
    import { register } from 'node:module';
    register(${JSON.stringify(resolver)}, import.meta.url);
    const { domainDatabase: db } = await import('./server/manus-domain/database.ts');
    const { domainRepository: repository } = await import('./server/manus-domain/repository.ts');
    const prepare = db.prepare.bind(db);
    db.prepare = sql => {
      const statement = prepare(sql);
      if (sql === 'SELECT * FROM manus_records WHERE entity = ?') {
        const all = statement.all.bind(statement);
        statement.all = (...args) => {
          const rows = all(...args);
          process.send({ kind: 'snapshot', count: rows.length });
          // Hold the real guard snapshot long enough for the second process to race.
          // No rows, decisions or SQLite locks are mocked.
          Atomics.wait(new Int32Array(new SharedArrayBuffer(4)), 0, 0, 500);
          return rows;
        };
      }
      return statement;
    };
    process.on('message', ({ id }) => {
      try { repository.remove('Operator', id, 1, ${JSON.stringify(actor)}); process.send({ kind: 'result', ok: true }); }
      catch (error) { process.send({ kind: 'result', ok: false, code: error.code, message: error.message }); }
      process.disconnect();
    });
    process.send({ kind: 'ready' });
  `);
});

test.after(() => { for (const child of children) child.kill(); });

function seedPair() {
  domainDatabase.exec('DELETE FROM manus_records; DELETE FROM manus_audit;');
  for (const id of ['a', 'b']) {
    domainDatabase.prepare('INSERT INTO manus_records (entity,id,version,data,created_at,updated_at) VALUES (?,?,1,?,0,0)')
      .run('Operator', id, JSON.stringify({ name: id, status: 'active', level: 'manager' }));
  }
}

function startWorker() {
  const child = fork(path.join(root, 'delete-worker.mjs'), [], {
    execArgv: [], env: { ...process.env, APP_DATA_DIR: path.join(root, 'data') },
    stdio: ['ignore', 'ignore', 'pipe', 'ipc'],
  });
  children.add(child);
  let stderr = '';
  child.stderr.on('data', data => { stderr += data; });
  const event = kind => new Promise((resolve, reject) => {
    child.on('message', message => { if (message.kind === kind) resolve(message); });
    child.on('error', reject);
    child.on('exit', code => { if (code) reject(new Error(stderr || `worker exit ${code}`)); });
  });
  return { child, ready: event('ready'), snapshot: event('snapshot'), result: event('result') };
}

test('two processes cannot delete both remaining protected administrators', { timeout: 15000 }, async () => {
  seedPair();
  const first = startWorker(), second = startWorker();
  await Promise.all([first.ready, second.ready]);
  first.child.send({ id: 'a' });
  await first.snapshot;
  second.child.send({ id: 'b' });
  const results = await Promise.all([first.result, second.result]);
  assert.equal(results.filter(result => result.ok).length, 1, JSON.stringify(results));
  assert.equal(results.find(result => !result.ok)?.code, 'FORBIDDEN');
  assert.equal(domainDatabase.prepare('SELECT COUNT(*) AS n FROM manus_records').get().n, 1);
  assert.equal(domainDatabase.prepare("SELECT COUNT(*) AS n FROM manus_audit WHERE action='delete'").get().n, 1);
});

test('a failed delete audit rolls the account deletion back', () => {
  seedPair();
  domainDatabase.exec("CREATE TRIGGER fail_delete_audit BEFORE INSERT ON manus_audit WHEN NEW.action='delete' BEGIN SELECT RAISE(ABORT, 'audit unavailable'); END;");
  try {
    assert.throws(() => domainRepository.remove('Operator', 'a', 1, actor), /audit unavailable/u);
    assert.equal(domainDatabase.prepare('SELECT COUNT(*) AS n FROM manus_records').get().n, 2);
    assert.equal(domainDatabase.prepare('SELECT COUNT(*) AS n FROM manus_audit').get().n, 0);
    assert.equal(domainDatabase.isTransaction, false);
  } finally {
    domainDatabase.exec('DROP TRIGGER fail_delete_audit');
  }
});

test('an account password stays server-only even without a sensitive declaration', () => {
  const created = domainRepository.create('Operator', {
    name: 'New account', email: 'private-probe@example.test', initialPassword: 'Synthetic!2026', level: 'manager',
  }, actor);
  assert.deepEqual(domainRepository.permissions('Operator', actor).secretFields, ['initialPassword']);
  assert.equal(created.initialPassword, undefined);
  assert.equal(created._initialPassword, 'Synthetic!2026', 'the one-time setup result remains available');
  assert.match(domainRepository.rows('Operator').find(row => row.id === created.id).initialPassword, /^scrypt-v1\$/u);
  for (const record of [domainRepository.get('Operator',created.id,actor), ...domainRepository.list('Operator',actor).filter(row=>row.id===created.id)]) {
    assert.equal(record.email, 'private-probe@example.test');
    assert.equal(record.initialPassword, undefined);
  }
  const updated = domainRepository.update('Operator',created.id,{ name:'Updated account',initialPassword:'' },created.version,actor);
  assert.equal(updated.name,'Updated account');
  assert.match(domainRepository.rows('Operator').find(row=>row.id===created.id).initialPassword,/^scrypt-v1\$/u);
  const audits = domainDatabase.prepare('SELECT detail FROM manus_audit WHERE record_id=?').all(created.id);
  assert.equal(JSON.stringify(audits).includes('scrypt-v1$'),false);
  assert.equal(JSON.stringify(audits).includes('Synthetic!2026'),false);
});

test('legacy audit history omits account secrets but retains ordinary field changes', () => {
  seedPair();
  const legacy = { name: 'Renamed administrator', email: 'ordinary@example.test', initialPassword: 'scrypt-v1$legacy-secret' };
  domainDatabase.prepare('INSERT INTO manus_audit (id,entity,record_id,action,actor_id,at,detail) VALUES (?,?,?,?,?,?,?)')
    .run('legacy-secret-audit','Operator','a','update',actor.id,1,JSON.stringify(legacy));
  const history = domainRepository.history('Operator','a',actor);
  assert.equal(JSON.stringify(history).includes('scrypt-v1$'),false);
  assert.equal(history[0].changes.some(change => change.field === 'initialPassword'),false);
  assert.ok(history[0].changes.some(change => change.field === 'email' && change.after === legacy.email));
  assert.ok(history[0].changes.some(change => change.field === 'name' && change.after === legacy.name));
  assert.equal(JSON.parse(domainDatabase.prepare('SELECT detail FROM manus_audit WHERE id=?').get('legacy-secret-audit').detail).initialPassword,legacy.initialPassword,'read projection does not rewrite historical evidence');
});

test('development write diagnostics omit credentials and create still requires them', () => {
  const originalEnvironment = process.env.NODE_ENV;
  const originalLog = console.log;
  const logs = [];
  process.env.NODE_ENV = 'development';
  console.log = (...args) => logs.push(args.join(' '));
  try {
    assert.throws(() => domainRepository.create('Operator', {
      name: 'Missing password', email: 'missing@example.test', initialPassword: '', level: 'manager',
    }, actor), /required/u);
    domainRepository.create('Operator', {
      name: 'Diagnostic account', email: 'diagnostic@example.test', initialPassword: 'LogProbe!2026', level: 'manager',
    }, actor);
    assert.ok(logs.some(line => line.startsWith('MANUS_WRITE_DELTA ')));
    assert.equal(logs.join('\n').includes('LogProbe!2026'), false);
    assert.equal(logs.join('\n').includes('scrypt-v1$'), false);
  } finally {
    console.log = originalLog;
    if (originalEnvironment === undefined) delete process.env.NODE_ENV;
    else process.env.NODE_ENV = originalEnvironment;
  }
});
