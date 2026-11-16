import test from 'node:test';
import assert from 'node:assert/strict';
import { register } from 'node:module';
import { mkdtemp, rm, writeFile } from 'node:fs/promises';
import { readdirSync, readFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import path from 'node:path';
import { fileURLToPath } from 'node:url';

// The three files that let a generated app talk to MySQL or PostgreSQL without the domain layer
// learning about promises: `sql-dialect.ts` (translation), `sql-bridge.ts` + `sql-worker.mjs`
// (a synchronous client over an asynchronous driver), and the facade in `database.ts`.
//
// Two kinds of check live here, and the split is deliberate.
//
//   - Translation is pure, so it is asserted against the SQL this adapter actually writes --
//     harvested out of the source at test time rather than retyped here. A rewrite that stops
//     matching the real corpus fails even if every hand-written example still passes.
//   - The bridge is asserted by running it. A real worker thread, a real `SharedArrayBuffer`, a
//     real `Atomics.wait`, and an in-memory driver written to a temp directory. Including the
//     one property the whole design rests on: the answer is back before the event loop turns.
//
// What is NOT asserted here is a real MySQL or PostgreSQL server, because neither `mysql2` nor
// `pg` is a dependency of this repository. Those tests skip, loudly, and the lane report carries
// the transcript of the same checks run against MariaDB 10.11 and PostgreSQL 16.
const HERE = path.dirname(fileURLToPath(import.meta.url));
const ADAPTER = path.join(HERE, '../../shared/ProviderAdapters/local-sqlite/server/manus-domain');

const unsupported = process.features.typescript
  ? false
  : 'this Node has no built-in TypeScript stripping (22.18+ / 23.6+)';

let dialect = null;
let bridge = null;
let scratch = null;

test.before(async () => {
  if (unsupported) return;
  register('./adapter-resolver.mjs', import.meta.url);
  scratch = await mkdtemp(path.join(tmpdir(), 'forge-sql-dialect-'));
  dialect = await import(path.join(ADAPTER, 'sql-dialect.ts'));
  bridge = await import(path.join(ADAPTER, 'sql-bridge.ts'));
});

test.after(async () => {
  if (scratch) await rm(scratch, { recursive: true, force: true }).catch(() => {});
});

/* ------------------------------------------------------------------ the real corpus */

/** Every `exec()` script in the adapter that creates tables, taken from the source as written. */
function schemaScripts() {
  const out = [];
  for (const file of readdirSync(ADAPTER).filter(name => name.endsWith('.ts'))) {
    const source = readFileSync(path.join(ADAPTER, file), 'utf8');
    for (const match of source.matchAll(/\.exec\(\s*`([\s\S]*?)`\s*\)/g)) {
      const script = match[1];
      // Interpolated scripts are not literal SQL and cannot be translated from the source text.
      if (script.includes('${') || !/CREATE TABLE/i.test(script)) continue;
      out.push({ file, script });
    }
  }
  return out;
}

/** Every fully literal statement handed to `prepare()` or `exec()`, likewise from the source. */
function literalStatements() {
  const out = [];
  for (const file of readdirSync(ADAPTER).filter(name => name.endsWith('.ts'))) {
    const source = readFileSync(path.join(ADAPTER, file), 'utf8');
    for (const match of source.matchAll(/\.(?:prepare|exec)\(\s*(['"`])([\s\S]*?)\1\s*\)/g)) {
      const sql = match[2];
      if (sql.includes('${') || !/^\s*(SELECT|INSERT|UPDATE|DELETE|PRAGMA|BEGIN|COMMIT|ROLLBACK|SAVEPOINT|RELEASE|CREATE|ALTER)\b/i.test(sql)) continue;
      out.push({ file, sql });
    }
  }
  return out;
}

test('the corpus this is tested against is the adapter\'s own SQL, and it is not empty', { skip: unsupported }, () => {
  // A harvest that silently stops matching turns every corpus test below into a green no-op.
  // These floors are the counts at the time of writing, rounded down.
  assert.ok(schemaScripts().length >= 10, `only ${schemaScripts().length} schema scripts harvested`);
  assert.ok(literalStatements().length >= 100, `only ${literalStatements().length} literal statements harvested`);
});

test('the default backend is untouched: translating to sqlite returns the same string', { skip: unsupported }, () => {
  for (const { file, sql } of literalStatements()) {
    assert.equal(dialect.translateStatement(sql, 'sqlite').sql, sql, `${file} was rewritten on the sqlite path`);
  }
  for (const { file, script } of schemaScripts()) {
    const rebuilt = dialect.translateScript(script, 'sqlite').map(statement => statement.sql).join(';\n');
    // Split and rejoined, so whitespace moves; nothing inside a statement may.
    for (const statement of dialect.splitStatements(script)) {
      assert.ok(rebuilt.includes(statement), `${file}: sqlite translation altered a statement`);
    }
  }
});

test('every table this adapter creates survives translation to both servers', { skip: unsupported }, () => {
  for (const { file, script } of schemaScripts()) {
    for (const target of ['mysql', 'postgres']) {
      const statements = dialect.translateScript(script, target);
      assert.ok(statements.length > 0, `${file}: nothing came out for ${target}`);
      for (const statement of statements) {
        assert.ok(!/\bAUTOINCREMENT\b/i.test(statement.sql), `${file}: AUTOINCREMENT left in ${target} SQL`);
        assert.ok(!/\bINSERT\s+OR\b/i.test(statement.sql), `${file}: INSERT OR left in ${target} SQL`);
      }
    }
  }
});

test('no key or indexed column reaches MySQL as an unsized TEXT', { skip: unsupported }, () => {
  // MySQL cannot put a `TEXT` column in a primary key, a unique constraint or an index without a
  // prefix length. Half of this schema's keys are `TEXT`, so getting this wrong is not a corner
  // case -- it is `manus_records` failing to create.
  for (const { file, script } of schemaScripts()) {
    const facts = dialect.collectSchemaFacts(script);
    for (const statement of dialect.translateScript(script, 'mysql')) {
      const table = /CREATE TABLE (?:IF NOT EXISTS )?(\w+)/i.exec(statement.sql);
      if (!table) continue;
      for (const column of facts.keyColumns?.[table[1]] ?? []) {
        const definition = new RegExp(`^\\s*${column}\\s+(\\S+)`, 'mi').exec(statement.sql);
        if (!definition) continue;
        assert.ok(
          !/^(LONGTEXT|TEXT|BLOB|LONGBLOB)$/i.test(definition[1]),
          `${file}: ${table[1]}.${column} is indexed but became ${definition[1]}`,
        );
      }
    }
  }
});

test('every millisecond timestamp column is at least 64 bits wide on both servers', { skip: unsupported }, () => {
  // `Date.now()` passed 2^31 twenty-four days after the epoch. A 32-bit column would accept the
  // write and hand back a different number, which no test that only checks "the insert worked"
  // would ever notice.
  for (const { file, script } of schemaScripts()) {
    for (const target of ['mysql', 'postgres']) {
      for (const statement of dialect.translateScript(script, target)) {
        for (const line of statement.sql.split('\n')) {
          const column = /^\s*(\w*(?:_at|_ts|at|deadline))\s+(\w+)/i.exec(line);
          if (!column || !/CREATE TABLE/i.test(statement.sql)) continue;
          if (/^(BIGINT|BIGSERIAL|VARCHAR|LONGTEXT|TEXT)/i.test(column[2])) continue;
          assert.fail(`${file}: ${column[1]} became ${column[2]} on ${target}`);
        }
      }
    }
  }
});

/* -------------------------------------------------------------------- placeholders */

test('postgres gets numbered placeholders, in order, and MySQL keeps question marks', { skip: unsupported }, () => {
  const sql = 'SELECT * FROM manus_records WHERE entity = ? AND id = ? AND tenant_id = ?';
  assert.equal(dialect.translateStatement(sql, 'mysql').sql, sql);
  assert.equal(
    dialect.translateStatement(sql, 'postgres').sql,
    'SELECT * FROM manus_records WHERE entity = $1 AND id = $2 AND tenant_id = $3',
  );
  assert.equal(dialect.translateStatement(sql, 'postgres').parameterCount, 3);
});

test('a question mark inside a string literal is not a placeholder', { skip: unsupported }, () => {
  const sql = `SELECT * FROM manus_audit WHERE detail = 'why? because' AND id = ?`;
  const translated = dialect.translateStatement(sql, 'postgres');
  assert.equal(translated.sql, `SELECT * FROM manus_audit WHERE detail = 'why? because' AND id = $1`);
  assert.equal(translated.parameterCount, 1);
});

test('a semicolon inside a string literal does not split the script', { skip: unsupported }, () => {
  const statements = dialect.splitStatements(`INSERT INTO t (a) VALUES ('x; y'); SELECT 1`);
  assert.equal(statements.length, 2);
  assert.equal(statements[0], `INSERT INTO t (a) VALUES ('x; y')`);
});

/* ------------------------------------------------------------------------- upserts */

test('INSERT OR IGNORE becomes each server\'s own way of not caring', { skip: unsupported }, () => {
  const sql = 'INSERT OR IGNORE INTO manus_autonumber_reservations (scope, value) VALUES (?, ?)';
  assert.equal(
    dialect.translateStatement(sql, 'mysql').sql,
    'INSERT IGNORE INTO manus_autonumber_reservations (scope, value) VALUES (?, ?)',
  );
  assert.equal(
    dialect.translateStatement(sql, 'postgres').sql,
    'INSERT INTO manus_autonumber_reservations (scope, value) VALUES ($1, $2) ON CONFLICT DO NOTHING',
  );
});

test('INSERT OR REPLACE needs the table\'s primary key on postgres, and says so when it has none', { skip: unsupported }, () => {
  const sql = 'INSERT OR REPLACE INTO manus_eval_subjects (identifier, entity, row_id) VALUES (?, ?, ?)';
  assert.equal(dialect.translateStatement(sql, 'mysql').sql, 'REPLACE INTO manus_eval_subjects (identifier, entity, row_id) VALUES (?, ?, ?)');

  // Without the schema fact, refusing is the only honest answer: a guessed conflict target
  // silently turns "replace this row" into "insert a second one".
  assert.throws(
    () => dialect.translateStatement(sql, 'postgres'),
    /SQL_DIALECT_UNSUPPORTED.*manus_eval_subjects.*primary key/s,
  );

  const facts = dialect.collectSchemaFacts(
    'CREATE TABLE manus_eval_subjects (identifier TEXT PRIMARY KEY, entity TEXT NOT NULL, row_id TEXT NOT NULL)',
  );
  assert.equal(
    dialect.translateStatement(sql, 'postgres', facts).sql,
    'INSERT INTO manus_eval_subjects (identifier, entity, row_id) VALUES ($1, $2, $3) '
    + 'ON CONFLICT (identifier) DO UPDATE SET entity = excluded.entity, row_id = excluded.row_id',
  );
});

test('ON CONFLICT DO UPDATE keeps the assignments that are not reading `excluded`', { skip: unsupported }, () => {
  // The real statement from `integrations.ts`: two columns come from the row being inserted, and
  // `version` counts up off the row already stored. Rewriting the second one would be a silent
  // change to optimistic locking.
  const sql = 'INSERT INTO manus_records (entity,id,data) VALUES (?,?,?) '
    + 'ON CONFLICT(entity,id) DO UPDATE SET data=excluded.data, version=manus_records.version+1, updated_at=excluded.updated_at';
  assert.equal(
    dialect.translateStatement(sql, 'mysql').sql,
    'INSERT INTO manus_records (entity,id,data) VALUES (?,?,?) '
    + 'ON DUPLICATE KEY UPDATE data=VALUES(data), version=manus_records.version+1, updated_at=VALUES(updated_at)',
  );
  // PostgreSQL wrote this syntax; only the placeholders move.
  assert.match(dialect.translateStatement(sql, 'postgres').sql, /ON CONFLICT\(entity,id\) DO UPDATE SET data=excluded\.data, version=manus_records\.version\+1/);
});

/* -------------------------------------------------------------------------- PRAGMA */

test('PRAGMA table_info becomes the information_schema question it really is', { skip: unsupported }, () => {
  for (const target of ['mysql', 'postgres']) {
    const translated = dialect.translateStatement('PRAGMA table_info(manus_scheduled_runs)', target);
    assert.equal(translated.skipped, false);
    assert.match(translated.sql, /information_schema/i);
    assert.match(translated.sql, /AS name/i, `${target}: callers read .name, so the alias is load-bearing`);
    assert.match(translated.sql, /manus_scheduled_runs/);
  }
});

test('the file-level PRAGMAs are dropped rather than sent to a server that would reject them', { skip: unsupported }, () => {
  for (const source of ['PRAGMA journal_mode = WAL', 'PRAGMA busy_timeout = 5000', 'PRAGMA foreign_keys = ON']) {
    for (const target of ['mysql', 'postgres']) {
      assert.equal(dialect.translateStatement(source, target).skipped, true, `${source} on ${target}`);
    }
  }
});

test('PRAGMA integrity_check still answers ok, because migrate.ts refuses to start otherwise', { skip: unsupported }, () => {
  for (const target of ['mysql', 'postgres']) {
    const translated = dialect.translateStatement('PRAGMA integrity_check', target);
    assert.equal(translated.skipped, false);
    assert.match(translated.sql, /'ok' AS integrity_check/);
  }
});

/* ---------------------------------------------------------------------- column types */

test('AUTOINCREMENT becomes each server\'s identity column', { skip: unsupported }, () => {
  const sql = 'CREATE TABLE users (id INTEGER PRIMARY KEY AUTOINCREMENT, open_id TEXT NOT NULL UNIQUE, name TEXT)';
  const mysql = dialect.translateStatement(sql, 'mysql').sql;
  assert.match(mysql, /id\s+BIGINT NOT NULL AUTO_INCREMENT PRIMARY KEY/);
  assert.match(mysql, /open_id\s+VARCHAR\(255\) NOT NULL UNIQUE/, 'a UNIQUE TEXT column needs a width');
  assert.match(mysql, /name\s+LONGTEXT/, 'an unindexed TEXT column should not be narrowed');
  assert.match(dialect.translateStatement(sql, 'postgres').sql, /id\s+BIGSERIAL PRIMARY KEY/);
});

test('a TEXT column is sized because of an index that lives in a later statement', { skip: unsupported }, () => {
  // This is the reason `translateScript` exists: statement by statement, nothing knows that
  // `tenant_id` is indexed, and MySQL refuses the index on a LONGTEXT.
  const script = `
    CREATE TABLE IF NOT EXISTS manus_records (
      entity TEXT NOT NULL, id TEXT NOT NULL, tenant_id TEXT, data TEXT NOT NULL,
      PRIMARY KEY (entity, id)
    );
    CREATE INDEX IF NOT EXISTS manus_records_tenant ON manus_records(entity, tenant_id);
  `;
  const created = dialect.translateScript(script, 'mysql')[0].sql;
  assert.match(created, /tenant_id\s+VARCHAR\(255\)/);
  assert.match(created, /data\s+LONGTEXT/, 'the payload column must stay wide');

  // Alone, without the index in view, the same table sizes only its primary key.
  const alone = dialect.translateStatement(dialect.splitStatements(script)[0], 'mysql').sql;
  assert.match(alone, /tenant_id\s+LONGTEXT/);
});

test('a TEXT column with a DEFAULT is given a width, because MySQL refuses a default on TEXT', { skip: unsupported }, () => {
  const sql = `ALTER TABLE manus_assistant_mcp_servers ADD COLUMN options TEXT NOT NULL DEFAULT '{}'`;
  assert.match(dialect.translateStatement(sql, 'mysql').sql, /options VARCHAR\(255\) NOT NULL DEFAULT '\{\}'/);
  assert.match(dialect.translateStatement(sql, 'postgres').sql, /options TEXT NOT NULL DEFAULT '\{\}'/);
});

/* ----------------------------------------------------------------------- expressions */

test('json_extract keeps meaning the same thing on both servers', { skip: unsupported }, () => {
  const sql = `SELECT json_extract(data, '$.owner') AS owner FROM manus_records`;
  // Without JSON_UNQUOTE, MySQL hands back `"u-1"` where SQLite hands back `u-1`, and every
  // comparison against a plain string quietly stops matching.
  assert.match(dialect.translateStatement(sql, 'mysql').sql, /JSON_UNQUOTE\(JSON_EXTRACT\(data, '\$\.owner'\)\)/);
  assert.match(dialect.translateStatement(sql, 'postgres').sql, /\(data\)::jsonb ->> 'owner'/);
  assert.match(
    dialect.translateStatement(`SELECT json_extract(data, '$.a.b') FROM t`, 'postgres').sql,
    /\(data\)::jsonb #>> '\{a,b\}'/,
  );
});

test('`||` becomes CONCAT for MySQL, where the operator means OR', { skip: unsupported }, () => {
  const sql = `SELECT name || ' (' || code || ')' AS label FROM t`;
  assert.match(dialect.translateStatement(sql, 'mysql').sql, /CONCAT\(name, ' \(', code, '\)'\)/);
  assert.equal(dialect.translateStatement(sql, 'postgres').sql, sql, 'postgres reads `||` the same way SQLite does');
});

test('strftime translates the formats it knows and refuses the ones it does not', { skip: unsupported }, () => {
  assert.match(dialect.translateStatement(`SELECT strftime('%s', at) FROM t`, 'mysql').sql, /UNIX_TIMESTAMP\(at\)/);
  assert.match(dialect.translateStatement(`SELECT strftime('%s', at) FROM t`, 'postgres').sql, /EXTRACT\(EPOCH FROM \(at\)::timestamptz\)::bigint/);
  assert.match(dialect.translateStatement(`SELECT strftime('%Y-%m-%d', at) FROM t`, 'postgres').sql, /TO_CHAR\(\(at\)::timestamptz, 'YYYY-MM-DD'\)/);
  assert.throws(
    () => dialect.translateStatement(`SELECT strftime('%j', at) FROM t`, 'mysql'),
    /SQL_DIALECT_UNSUPPORTED.*%j/s,
  );
});

test('ORDER BY ... COLLATE NOCASE keeps sorting case-insensitively', { skip: unsupported }, () => {
  const sql = 'SELECT * FROM manus_assistant_skills ORDER BY name COLLATE NOCASE';
  assert.match(dialect.translateStatement(sql, 'mysql').sql, /ORDER BY name COLLATE utf8mb4_general_ci/);
  assert.match(dialect.translateStatement(sql, 'postgres').sql, /ORDER BY LOWER\(name\)/);
});

/* ---------------------------------------------------------------------- transactions */

test('the transaction verbs are translated and classified', { skip: unsupported }, () => {
  const expected = [
    ['BEGIN IMMEDIATE', 'begin', 'START TRANSACTION', 'BEGIN'],
    ['COMMIT', 'commit', 'COMMIT', 'COMMIT'],
    ['ROLLBACK', 'rollback', 'ROLLBACK', 'ROLLBACK'],
    ['SAVEPOINT sp_1', 'savepoint', 'SAVEPOINT sp_1', 'SAVEPOINT sp_1'],
    // SQLite lets the keyword be dropped; both servers require it.
    ['RELEASE sp_1', 'release', 'RELEASE SAVEPOINT sp_1', 'RELEASE SAVEPOINT sp_1'],
    ['ROLLBACK TO SAVEPOINT sp_1', 'rollback-to', 'ROLLBACK TO SAVEPOINT sp_1', 'ROLLBACK TO SAVEPOINT sp_1'],
  ];
  for (const [source, kind, mysql, postgres] of expected) {
    assert.equal(dialect.classifyStatement(source), kind, source);
    assert.equal(dialect.translateStatement(source, 'mysql').sql, mysql);
    assert.equal(dialect.translateStatement(source, 'postgres').sql, postgres);
  }
});

/* ----------------------------------------------------------------------- parameters */

test('parameters are normalized to what each driver will accept', { skip: unsupported }, () => {
  const values = [true, false, undefined, 5n, 'text', null, 7];
  assert.deepEqual(dialect.normalizeParameters(values, 'mysql'), [1, 0, null, 5, 'text', null, 7]);
  assert.deepEqual(dialect.normalizeParameters(values, 'postgres'), [1, 0, null, 5, 'text', null, 7]);
  // The sqlite path must not touch them at all.
  assert.equal(dialect.normalizeParameters(values, 'sqlite'), values);
  // A bigint past the double's reach becomes a string rather than a wrong number.
  assert.deepEqual(dialect.normalizeParameters([2n ** 70n], 'postgres'), ['1180591620717411303424']);
});

/* ------------------------------------------------------------------- connection config */

test('connection settings are read from the environment both spellings allow', { skip: unsupported }, () => {
  assert.deepEqual(
    bridge.resolveConnectionConfig('mysql', { DATABASE_URL: 'mysql://manus:manus_probe_pw@127.0.0.1:3306/manus_probe' }),
    { host: '127.0.0.1', port: 3306, user: 'manus', password: 'manus_probe_pw', database: 'manus_probe' },
  );
  assert.deepEqual(
    bridge.resolveConnectionConfig('mysql', { MYSQL_HOST: 'db', MYSQL_USER: 'app', MYSQL_PASSWORD: 'p', MYSQL_DATABASE: 'shop' }),
    { host: 'db', port: 3306, user: 'app', password: 'p', database: 'shop' },
  );
  assert.deepEqual(
    bridge.resolveConnectionConfig('supabase-postgres', { DATABASE_URL: 'postgres://postgres:probe@127.0.0.1:5433/postgres' }),
    { connectionString: 'postgres://postgres:probe@127.0.0.1:5433/postgres' },
  );
  // A misconfiguration should name the variables, not surface later as a connection refusal.
  assert.throws(() => bridge.resolveConnectionConfig('mysql', {}), /DATABASE_CONFIG_MISSING.*MYSQL_DATABASE/s);
  assert.throws(
    () => bridge.resolveConnectionConfig('mysql', { DATABASE_URL: 'postgres://x/y' }),
    /DATABASE_CONFIG_INVALID.*postgres/s,
  );
});

/* --------------------------------------------------------------------- the sync bridge */

/**
 * An in-memory driver, written to a temp directory and loaded by the worker through the module
 * specifier the bridge accepts. It is asynchronous on purpose -- a driver that resolved on the
 * same tick would not be testing anything.
 */
async function writeDriver(body) {
  const file = path.join(scratch, `driver-${Math.random().toString(36).slice(2)}.mjs`);
  await writeFile(file, body, 'utf8');
  return file;
}

const RECORDING_DRIVER = `
export async function createDriver(config) {
  const rows = new Map();
  return {
    async query(sql, params) {
      // Two turns of the event loop, so a bridge that only looked synchronous would be caught.
      await new Promise(resolve => setTimeout(resolve, 1));
      if (/^INSERT/i.test(sql)) { rows.set(params[0], { id: params[0], value: params[1], tag: config.tag }); return { rows: [], changes: 1 }; }
      if (/^SELECT ONE/i.test(sql)) { const row = rows.get(params[0]); return { rows: row ? [row] : [], changes: 0 }; }
      if (/^SELECT ALL/i.test(sql)) return { rows: [...rows.values()], changes: 0 };
      if (/^BOOM/i.test(sql)) { const error = new Error('driver said no'); error.code = 'ER_NOPE'; throw error; }
      if (/^SILENT/i.test(sql)) { await new Promise(() => {}); }
      return { rows: [], changes: 0 };
    },
    async close() {},
  };
}
`;

test('the bridge returns a driver\'s answer synchronously, before the event loop turns', { skip: unsupported }, async () => {
  const driver = await writeDriver(RECORDING_DRIVER);
  const client = bridge.createSyncSqlClient({ driver, config: { tag: 'probe' } });
  try {
    const written = client.run('INSERT', ['a', 'first']);
    assert.equal(written.changes, 1);

    // The claim the whole design rests on. If `get` were secretly asynchronous, this microtask --
    // queued before the call and never awaited -- would have run by the time the value is here.
    let turned = false;
    queueMicrotask(() => { turned = true; });
    const row = client.get('SELECT ONE', ['a']);
    assert.equal(turned, false, 'the bridge yielded to the event loop, so it is not synchronous');
    assert.deepEqual(row, { id: 'a', value: 'first', tag: 'probe' });

    client.run('INSERT', ['b', 'second']);
    assert.deepEqual(client.all('SELECT ALL', []).map(r => r.id), ['a', 'b']);
    assert.equal(client.get('SELECT ONE', ['missing']), undefined, 'a miss must be undefined, as node:sqlite gives');
  } finally {
    client.close();
  }
});

test('a driver error is thrown at the call site, with its message and code, and the client survives', { skip: unsupported }, async () => {
  const driver = await writeDriver(RECORDING_DRIVER);
  const client = bridge.createSyncSqlClient({ driver, config: {} });
  try {
    client.run('INSERT', ['a', 'first']);
    let thrown;
    assert.throws(() => client.all('BOOM', []), error => { thrown = error; return /driver said no/.test(error.message); });
    assert.equal(thrown.code, 'ER_NOPE', 'the driver\'s error code must survive the port, so callers can branch on it');
    // The connection is not poisoned by a rejected statement.
    assert.deepEqual(client.get('SELECT ONE', ['a']), { id: 'a', value: 'first', tag: undefined });
  } finally {
    client.close();
  }
});

test('a driver that never answers is abandoned at the deadline rather than hanging the process', { skip: unsupported }, async () => {
  const driver = await writeDriver(RECORDING_DRIVER);
  const client = bridge.createSyncSqlClient({ driver, config: {}, timeoutMs: 400 });
  try {
    const started = Date.now();
    assert.throws(() => client.run('SILENT', []), /SQL_BRIDGE_TIMEOUT/);
    const elapsed = Date.now() - started;
    assert.ok(elapsed >= 350 && elapsed < 5000, `gave up after ${elapsed}ms`);
  } finally {
    client.close();
  }
});

test('a missing driver package is named, rather than failing somewhere else', { skip: unsupported }, async () => {
  const driver = await writeDriver(`export async function createDriver() { await import('mysql2/promise'); }`);
  const client = bridge.createSyncSqlClient({ driver, config: {} });
  try {
    // Either the package is genuinely absent -- the case this message exists for -- or it is
    // installed, and then the driver simply returns nothing usable. Both are acceptable here;
    // what is not acceptable is a raw resolution stack reaching the domain layer.
    assert.throws(() => client.run('SELECT 1', []), error => {
      assert.ok(/mysql2|SQL_BRIDGE_DRIVER_INVALID/.test(error.message), error.message);
      return true;
    });
  } finally {
    client.close();
  }
});

test('a closed client refuses further statements instead of blocking forever', { skip: unsupported }, async () => {
  const driver = await writeDriver(RECORDING_DRIVER);
  const client = bridge.createSyncSqlClient({ driver, config: {} });
  client.run('INSERT', ['a', 'first']);
  client.close();
  client.close(); // idempotent
  assert.throws(() => client.get('SELECT ONE', ['a']), /SQL_BRIDGE_CLOSED/);
});

/* ------------------------------------------------------------------------- the facade */

test('with DATABASE_PROVIDER unset the facade is still the node:sqlite handle', { skip: unsupported }, async () => {
  const previous = process.env.DATABASE_PROVIDER;
  const previousData = process.env.APP_DATA_DIR;
  delete process.env.DATABASE_PROVIDER;
  process.env.APP_DATA_DIR = await mkdtemp(path.join(tmpdir(), 'forge-sql-default-'));
  try {
    const { domainDatabase } = await import(path.join(ADAPTER, 'database.ts'));
    // The platform schema created itself, on the default path, with nothing translated.
    const columns = domainDatabase.prepare('PRAGMA table_info(manus_records)').all().map(row => row.name);
    assert.deepEqual(columns.sort(), ['created_at', 'data', 'entity', 'id', 'owner_id', 'tenant_id', 'updated_at', 'version']);
    // `PRAGMA` reaching SQLite unmodified is the tell that no translation happened.
    assert.equal(domainDatabase.prepare('PRAGMA integrity_check').get().integrity_check, 'ok');
    assert.equal(domainDatabase.isTransaction, false);
    domainDatabase.exec('BEGIN IMMEDIATE');
    assert.equal(domainDatabase.isTransaction, true, 'isTransaction must still be the driver\'s own answer');
    domainDatabase.exec('ROLLBACK');
  } finally {
    await rm(process.env.APP_DATA_DIR, { recursive: true, force: true }).catch(() => {});
    if (previousData === undefined) delete process.env.APP_DATA_DIR; else process.env.APP_DATA_DIR = previousData;
    if (previous !== undefined) process.env.DATABASE_PROVIDER = previous;
  }
});

test('an unknown DATABASE_PROVIDER is refused by name', { skip: unsupported }, () => {
  // Asserted on the module text rather than by importing it a second time: `database.ts` opens a
  // connection at module load, and a test cannot un-import it to try another value.
  const source = readFileSync(path.join(ADAPTER, 'database.ts'), 'utf8');
  assert.match(source, /DATABASE_PROVIDER_INVALID/);
  assert.match(source, /local-sqtite|local-sqlite, mysql or supabase-postgres/);
});

/* --------------------------------------------------- the real servers, when they are there */

const drivers = await (async () => {
  const available = {};
  for (const [name, specifier] of [['mysql', 'mysql2/promise'], ['postgres', 'pg']]) {
    try { await import(specifier); available[name] = true; } catch { available[name] = false; }
  }
  return available;
})();

for (const [name, target, config] of [
  ['MariaDB', 'mysql', { host: '127.0.0.1', port: 3306, user: 'manus', password: 'manus_probe_pw', database: 'manus_probe' }],
  ['PostgreSQL', 'postgres', { connectionString: 'postgres://postgres:probe@127.0.0.1:5433/postgres' }],
]) {
  const missing = unsupported || (drivers[target] ? false : `the "${target === 'mysql' ? 'mysql2' : 'pg'}" package is not installed in this repository`);
  test(`the translated schema is accepted by a real ${name}`, { skip: missing }, () => {
    const table = `lane_a_${process.pid}`;
    const client = bridge.createSyncSqlClient({ driver: target, config, timeoutMs: 10000 });
    try {
      for (const statement of dialect.translateScript(`
        CREATE TABLE IF NOT EXISTS ${table} (
          entity TEXT NOT NULL, id TEXT NOT NULL, tenant_id TEXT, version INTEGER NOT NULL DEFAULT 1,
          data TEXT NOT NULL, created_at INTEGER NOT NULL, PRIMARY KEY (entity, id)
        );
        CREATE INDEX IF NOT EXISTS ${table}_tenant ON ${table}(entity, tenant_id);
      `, target)) {
        if (!statement.skipped) client.run(statement.sql, []);
      }
      const now = Date.now();
      const insert = dialect.translateStatement(`INSERT INTO ${table} (entity,id,tenant_id,version,data,created_at) VALUES (?,?,?,?,?,?)`, target);
      client.run(insert.sql, dialect.normalizeParameters(['Order', 'o-1', 't-1', 1, '{"total":1}', now], target));
      const read = dialect.translateStatement(`SELECT * FROM ${table} WHERE entity = ? AND id = ?`, target);
      const row = client.get(read.sql, ['Order', 'o-1']);
      assert.equal(row.created_at, now, 'a millisecond timestamp did not survive the round trip');
      assert.equal(Number(row.version), 1);
    } finally {
      try { client.run(`DROP TABLE IF EXISTS ${table}`, []); } catch { /* best effort */ }
      client.close();
    }
  });
}
