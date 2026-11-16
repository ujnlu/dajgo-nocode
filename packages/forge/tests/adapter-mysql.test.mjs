// The MySQL adapter, against a MySQL server.
//
// A fake driver would prove the SQL strings are the strings we meant to write, which is not
// the thing that goes wrong. What goes wrong is that MySQL disagrees with SQLite about what
// the SQL *means*: `TEXT PRIMARY KEY` is not a key, `id` and `ID` are the same row under the
// default collation, an UPDATE that changes nothing reports zero rows affected and the
// product reads that as a version conflict, and `CREATE TABLE` inside a transaction commits
// it. None of those are syntax errors. All of them are silent, and all of them are only
// visible from a real server.
//
// So this file connects to one. Every case builds its own database (`manus_probe_t<hex>`),
// runs against it, and drops it -- no shared fixture, no ordering between cases, nothing
// left behind. If there is no server, or no driver, the cases are SKIPPED with the reason
// printed; they never pass by not running.
//
// Local setup this expects (MariaDB 10.11 on 3306):
//   sudo mysql -e "CREATE USER 'manus'@'%' IDENTIFIED BY 'manus_probe_pw'"
//   sudo mysql -e "GRANT ALL PRIVILEGES ON \`manus\_probe\_%\`.* TO 'manus'@'%'"
// Override with MYSQL_HOST / MYSQL_PORT / MYSQL_USER / MYSQL_PASSWORD, or DATABASE_URL.
import test from 'node:test';
import assert from 'node:assert/strict';
import { createRequire } from 'node:module';
import { randomBytes } from 'node:crypto';
import { mkdtemp, mkdir, readFile, writeFile, stat } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { installDatabaseProvider } from '../../shared/scripts/compile-database-provider.mjs';

const here = path.dirname(fileURLToPath(import.meta.url));
const repoRoot = path.resolve(here, '../../..');
const providerAdaptersRoot = path.join(repoRoot, 'packages/shared/ProviderAdapters');
// `mysql-schema.ts` sits with the other cross-dialect machinery in the shared adapter, not
// in the overlay: `database.ts` lives there and has to be able to import it. The overlay
// holds only what genuinely differs between the two targets, which is `migrate.ts`.
const sharedDomain = path.join(providerAdaptersRoot, 'local-sqlite/server/manus-domain');
const overlayDomain = path.join(providerAdaptersRoot, 'mysql/server/manus-domain');

const { mysqlSchemaStatements, mysqlSchemaTables, isPlatformSchemaStatement, stripPlatformSchema, splitSqlStatements } =
  await import(path.join(sharedDomain, 'mysql-schema.ts'));

// ---------------------------------------------------------------------------------------
// Reaching a server
// ---------------------------------------------------------------------------------------

// `mysql2` is a dependency of the *generated app*, not of this repository -- forge has no
// `node_modules` at all. These are the places a checkout of this machine actually has one;
// MYSQL2_ROOT lets CI point at its own without editing the test.
const DRIVER_CANDIDATES = [
  process.env.MYSQL2_ROOT,
  path.join(repoRoot, 'packages/forge'),
  repoRoot,
  '/home/ubuntu/nocode-tsx-runtime',
].filter(Boolean);

function loadDriver() {
  for (const root of DRIVER_CANDIDATES) {
    try {
      return createRequire(path.join(root, 'noop.cjs'))('mysql2/promise');
    } catch { /* try the next one */ }
  }
  return null;
}

const driver = loadDriver();

// Resolved through the bridge the generated app actually uses, so a change to how
// `DATABASE_URL` / `MYSQL_*` are read reaches these cases instead of being shadowed by a
// second copy of the same logic living in the test.
const { resolveConnectionConfig } = await import(path.join(sharedDomain, 'sql-bridge.ts'));

const connection = (() => {
  try {
    return {
      ...resolveConnectionConfig('mysql', {
        MYSQL_HOST: '127.0.0.1',
        MYSQL_PORT: '3306',
        MYSQL_USER: 'manus',
        MYSQL_PASSWORD: 'manus_probe_pw',
        ...process.env,
        // The per-case databases are created below; the server-level connection names none.
        MYSQL_DATABASE: 'manus_probe',
      }),
      charset: 'utf8mb4',
      // What `sql-worker.mjs` opens the real connection with. See the no-op-update case.
      supportBigNumbers: true,
      bigNumberStrings: false,
      multipleStatements: false,
    };
  } catch {
    return null;
  }
})();

async function probe() {
  if (!driver) {
    return `mysql2 is not resolvable from any of ${DRIVER_CANDIDATES.join(', ')} -- set MYSQL2_ROOT`;
  }
  if (!connection) return 'no MySQL connection could be resolved from the environment';
  try {
    const { database, ...server } = connection;
    const probed = await driver.createConnection({ ...server, connectTimeout: 4000 });
    await probed.end();
    return null;
  } catch (error) {
    return `${connection.user}@${connection.host}:${connection.port} is unreachable: ${error.message}`;
  }
}

const unavailable = await probe();
if (unavailable) {
  console.error(`[adapter-mysql] SKIPPING every real-database case: ${unavailable}`);
}
const needsServer = unavailable ? { skip: unavailable } : {};

/**
 * Run `body` against a database of its own. The name is random so parallel runs -- and the
 * peer sessions working in this repository at the same time -- never collide, and the
 * `manus_probe_` prefix is what the grant covers.
 */
async function withDatabase(body) {
  const name = `manus_probe_t${randomBytes(6).toString('hex')}`;
  const { database, ...server } = connection;
  const admin = await driver.createConnection(server);
  await admin.query(`CREATE DATABASE \`${name}\``);
  await admin.end();
  const client = await driver.createConnection({ ...server, database: name });
  try {
    for (const statement of mysqlSchemaStatements()) await client.query(statement);
    return await body(client, name);
  } finally {
    await client.end().catch(() => {});
    const cleanup = await driver.createConnection(server);
    await cleanup.query(`DROP DATABASE IF EXISTS \`${name}\``);
    await cleanup.end();
  }
}

const RECORD_COLUMNS = '(entity, id, owner_id, tenant_id, version, data, created_at, updated_at)';

// The exact statements `repository.ts` prepares. Copied verbatim rather than paraphrased:
// the point of running them is to find out whether *these* work, not whether something
// shaped like them does.
const INSERT_RECORD = `INSERT INTO manus_records ${RECORD_COLUMNS} VALUES (?, ?, ?, ?, 1, ?, ?, ?)`;
const UPDATE_RECORD = 'UPDATE manus_records SET data = ?, version = version + 1, updated_at = ? WHERE entity = ? AND id = ? AND version = ?';
const DELETE_RECORD = 'DELETE FROM manus_records WHERE entity = ? AND id = ? AND version = ?';
const INSERT_AUDIT = 'INSERT INTO manus_audit (id, entity, record_id, action, actor_id, at, detail) VALUES (?, ?, ?, ?, ?, ?, ?)';
const READ_AUDIT = 'SELECT action, actor_id, at, detail FROM manus_audit WHERE entity = ? AND record_id = ? ORDER BY at ASC, rowid ASC';

// ---------------------------------------------------------------------------------------
// Pure: the schema module itself
// ---------------------------------------------------------------------------------------

test('the adapter declares every platform table the domain modules create', async () => {
  // The authority is the SQLite source: whatever `CREATE TABLE IF NOT EXISTS manus_*`
  // appears anywhere under the local adapter has to have a MySQL declaration here, or that
  // table is created at runtime by a statement MySQL cannot honour.
  const domainRoot = path.join(providerAdaptersRoot, 'local-sqlite/server/manus-domain');
  const { readdir } = await import('node:fs/promises');
  const files = (await readdir(domainRoot)).filter(name => name.endsWith('.ts'));
  const declared = new Set();
  for (const file of files) {
    const source = await readFile(path.join(domainRoot, file), 'utf8');
    for (const match of source.matchAll(/CREATE TABLE IF NOT EXISTS\s+(manus_[a-z_]+)/gu)) {
      declared.add(match[1]);
    }
  }
  assert.ok(declared.size >= 25, `only found ${declared.size} platform tables to compare against`);

  const covered = new Set(mysqlSchemaTables());
  const missing = [...declared].filter(table => !covered.has(table)).sort();
  assert.deepEqual(missing, [], 'these tables have no MySQL declaration and would be created by SQLite-dialect DDL at runtime');

  // `users` is the template's own table, created in `server/db.ts` rather than a domain
  // module, and it has the same problem: `INTEGER PRIMARY KEY AUTOINCREMENT`.
  assert.ok(covered.has('users'), 'the template user table is not in the MySQL schema');
});

test('no MySQL declaration keeps a SQLite-only spelling', () => {
  for (const statement of mysqlSchemaStatements()) {
    const table = /`([^`]+)`/u.exec(statement)[1];
    assert.doesNotMatch(statement, /AUTOINCREMENT/u, `${table} uses SQLite's AUTOINCREMENT`);
    // `TEXT PRIMARY KEY` and friends: InnoDB refuses a BLOB/TEXT column in any key.
    assert.doesNotMatch(statement, /\bTEXT\b[^,\n]*\bPRIMARY KEY\b/u, `${table} keys a TEXT column`);
    assert.doesNotMatch(statement, /\bINTEGER\b/u, `${table} uses SQLite's INTEGER instead of INT/BIGINT`);
    // A partial index is SQLite-only; MySQL's NULL-distinct unique keys replace it.
    assert.doesNotMatch(statement, /CREATE.*INDEX[\s\S]*WHERE/u, `${table} declares a partial index`);
  }
});

test('every keyed identifier column compares byte for byte', () => {
  // Under the default utf8mb4 collation `WHERE id = 'ab'` matches a row stored as 'AB', and
  // the two cannot both exist as primary keys. SQLite compares TEXT with BINARY, so every
  // key column has to say so explicitly or identity quietly changes meaning.
  for (const statement of mysqlSchemaStatements()) {
    const table = /`([^`]+)`/u.exec(statement)[1];
    const keyed = [...statement.matchAll(/(?:PRIMARY KEY|UNIQUE KEY [^(]*)\(([^)]+)\)/gu)]
      .flatMap(match => [...match[1].matchAll(/`([^`]+)`/gu)].map(column => column[1]));
    for (const column of keyed) {
      const declaration = new RegExp(`^\\s*\`${column}\`\\s+([^,\\n]+)`, 'mu').exec(statement);
      if (!declaration) continue;
      const type = declaration[1];
      if (/AUTO_INCREMENT|^INT\b|^BIGINT\b/u.test(type.trim())) continue;
      assert.match(type, /utf8mb4_bin/u, `${table}.${column} is a key but folds case`);
    }
  }
});

test('splitting a script respects quoting, comments and escapes', () => {
  assert.deepEqual(splitSqlStatements("SELECT ';' AS a; SELECT 1"), ["SELECT ';' AS a", 'SELECT 1']);
  assert.deepEqual(splitSqlStatements('SELECT "a;b"; SELECT `c;d`'), ['SELECT "a;b"', 'SELECT `c;d`']);
  assert.deepEqual(splitSqlStatements("SELECT 'it''s;fine'"), ["SELECT 'it''s;fine'"]);
  assert.deepEqual(splitSqlStatements("SELECT '\\';'"), ["SELECT '\\';'"]);
  assert.deepEqual(splitSqlStatements('SELECT 1 -- ;not a statement\n; SELECT 2'), ['SELECT 1', 'SELECT 2']);
  assert.deepEqual(splitSqlStatements('SELECT 1 /* ; */ ; SELECT 2'), ['SELECT 1', 'SELECT 2']);
  assert.deepEqual(splitSqlStatements('  ;; \n '), []);
});

test('platform DDL is recognised and a product\'s own DDL is left alone', () => {
  assert.equal(isPlatformSchemaStatement('CREATE TABLE IF NOT EXISTS manus_records (entity TEXT)'), true);
  assert.equal(isPlatformSchemaStatement('CREATE INDEX IF NOT EXISTS manus_audit_at ON manus_audit(at DESC)'), true);
  assert.equal(isPlatformSchemaStatement('CREATE UNIQUE INDEX manus_outbox_dedupe ON manus_outbox(dedupe_key)'), true);
  assert.equal(isPlatformSchemaStatement('CREATE TABLE IF NOT EXISTS users (id INTEGER PRIMARY KEY AUTOINCREMENT)'), true);
  assert.equal(isPlatformSchemaStatement('CREATE TABLE IF NOT EXISTS shop_orders (id TEXT PRIMARY KEY)'), false);
  assert.equal(isPlatformSchemaStatement('SELECT * FROM manus_records'), false);
  assert.equal(isPlatformSchemaStatement('ALTER TABLE manus_credentials ADD COLUMN x TEXT'), false);

  // The block that opens `database.ts`: six tables and three indexes in one `exec`. On the
  // MySQL target the whole call is a no-op, because this module already created them.
  const opener = `
    CREATE TABLE IF NOT EXISTS manus_trash (entity TEXT NOT NULL, id TEXT NOT NULL, PRIMARY KEY (entity,id));
    CREATE TABLE IF NOT EXISTS manus_records (entity TEXT NOT NULL, id TEXT NOT NULL, PRIMARY KEY (entity, id));
    CREATE INDEX IF NOT EXISTS manus_records_tenant ON manus_records(entity, tenant_id);
  `;
  assert.deepEqual(stripPlatformSchema(opener), []);
  assert.deepEqual(
    stripPlatformSchema(`${opener}\nCREATE TABLE IF NOT EXISTS shop_orders (id TEXT PRIMARY KEY);`),
    ['CREATE TABLE IF NOT EXISTS shop_orders (id TEXT PRIMARY KEY)'],
  );
});

// ---------------------------------------------------------------------------------------
// Against the server: schema
// ---------------------------------------------------------------------------------------

test('the whole schema applies to a fresh MySQL database, twice', needsServer, async () => {
  await withDatabase(async (client, name) => {
    // `withDatabase` already ran it once; running it again is what every boot does.
    for (const statement of mysqlSchemaStatements()) await client.query(statement);

    const [rows] = await client.query(
      'SELECT TABLE_NAME AS name FROM information_schema.tables WHERE TABLE_SCHEMA = ?',
      [name],
    );
    const present = new Set(rows.map(row => row.name));
    const missing = mysqlSchemaTables().filter(table => !present.has(table));
    assert.deepEqual(missing, [], 'tables the server did not end up with');
    assert.equal(present.size, mysqlSchemaTables().length);
  });
});

test('the audit log keeps the monotonic cursor `webhooks.ts` replays from', needsServer, async () => {
  // MySQL has no implicit rowid, and `webhooks.ts` reads the audit log with
  // `SELECT rowid ... WHERE rowid > ? ORDER BY rowid ASC` as its delivery cursor. Without a
  // real column those queries error; with a non-monotonic one the webhook feed skips events.
  await withDatabase(async client => {
    for (let index = 0; index < 5; index += 1) {
      await client.execute(INSERT_AUDIT, [`a${index}`, 'Order', 'o1', 'update', 'u1', 1000 + index, '{}']);
    }
    const [[{ max }]] = await client.query('SELECT COALESCE(MAX(rowid), 0) AS max FROM manus_audit');
    assert.equal(Number(max), 5);

    const [batch] = await client.execute(
      'SELECT rowid, id FROM manus_audit WHERE rowid > ? ORDER BY rowid ASC LIMIT ?',
      [2, 10],
    );
    assert.deepEqual(batch.map(row => row.id), ['a2', 'a3', 'a4']);
    assert.deepEqual(batch.map(row => Number(row.rowid)), [3, 4, 5]);
  });
});

test('a dedupe key is unique when set and absent as often as it likes', needsServer, async () => {
  // SQLite says this with `CREATE UNIQUE INDEX ... WHERE dedupe_key IS NOT NULL`. MySQL has
  // no partial index and needs none -- NULLs are distinct in a unique key -- but that is a
  // claim about this server, not a fact to assume.
  await withDatabase(async client => {
    await client.execute(
      'INSERT INTO manus_notifications (id, account_id, title, created_at) VALUES (?, ?, ?, ?), (?, ?, ?, ?)',
      ['n1', 'u1', 'first', 1, 'n2', 'u1', 'second', 2],
    );
    await client.execute(
      'INSERT INTO manus_notifications (id, account_id, title, dedupe_key, created_at) VALUES (?, ?, ?, ?, ?)',
      ['n3', 'u1', 'once', 'daily-digest', 3],
    );
    await assert.rejects(
      client.execute(
        'INSERT INTO manus_notifications (id, account_id, title, dedupe_key, created_at) VALUES (?, ?, ?, ?, ?)',
        ['n4', 'u1', 'again', 'daily-digest', 4],
      ),
      error => error.code === 'ER_DUP_ENTRY',
    );
  });
});

// ---------------------------------------------------------------------------------------
// Against the server: the repository's own statements
// ---------------------------------------------------------------------------------------

test('a record round-trips through the statements repository.ts prepares', needsServer, async () => {
  await withDatabase(async client => {
    const data = JSON.stringify({ title: '午市套餐', price: 38, tags: ['热销'] });
    const [created] = await client.execute(INSERT_RECORD, ['Dish', 'd1', 'u1', 't1', data, 1000, 1000]);
    assert.equal(created.affectedRows, 1);

    const [[row]] = await client.execute('SELECT * FROM manus_records WHERE entity = ? AND id = ?', ['Dish', 'd1']);
    assert.equal(row.version, 1);
    assert.equal(row.owner_id, 'u1');
    assert.equal(row.tenant_id, 't1');
    // Non-ASCII survives the round trip; a latin1 client would hand back mojibake here.
    assert.deepEqual(JSON.parse(row.data), { title: '午市套餐', price: 38, tags: ['热销'] });
    assert.equal(typeof row.created_at, 'number');

    const [updated] = await client.execute(
      UPDATE_RECORD,
      [JSON.stringify({ title: '午市套餐', price: 42 }), 2000, 'Dish', 'd1', 1],
    );
    assert.equal(updated.affectedRows, 1);
    const [[after]] = await client.execute('SELECT version, data FROM manus_records WHERE entity = ? AND id = ?', ['Dish', 'd1']);
    assert.equal(after.version, 2);
    assert.equal(JSON.parse(after.data).price, 42);

    const [deleted] = await client.execute(DELETE_RECORD, ['Dish', 'd1', 2]);
    assert.equal(deleted.affectedRows, 1);
    const [remaining] = await client.execute('SELECT * FROM manus_records WHERE entity = ?', ['Dish']);
    assert.deepEqual(remaining, []);
  });
});

test('a timestamp past 2038 survives, and an id keeps its case', needsServer, async () => {
  await withDatabase(async client => {
    // `Date.now()` is a value an INT column silently truncates; the schema says BIGINT.
    const far = 4102444800000;
    await client.execute(INSERT_RECORD, ['Dish', 'd1', null, null, '{}', far, far]);
    const [[row]] = await client.execute('SELECT created_at FROM manus_records WHERE id = ?', ['d1']);
    assert.equal(Number(row.created_at), far);

    // Two ids that differ only in case are two records, and each `WHERE id = ?` finds one.
    await client.execute(INSERT_RECORD, ['Dish', 'D1', null, null, '{}', 1, 1]);
    const [both] = await client.execute('SELECT id FROM manus_records WHERE entity = ? ORDER BY id', ['Dish']);
    assert.equal(both.length, 2, 'the two ids collapsed into one row');
    const [[found]] = await client.execute('SELECT id FROM manus_records WHERE entity = ? AND id = ?', ['Dish', 'D1']);
    assert.equal(found.id, 'D1');
  });
});

test('a stale version loses the update and the winner keeps its own', needsServer, async () => {
  // Optimistic locking is the whole of the product's concurrency story: `repository.ts`
  // reads `changes === 0` as "someone else wrote first" and raises a conflict. If MySQL
  // counts differently -- and by default it counts rows *changed*, not rows *matched* --
  // then either conflicts are missed or they are invented.
  await withDatabase(async client => {
    await client.execute(INSERT_RECORD, ['Dish', 'd1', 'u1', null, JSON.stringify({ price: 10 }), 1, 1]);

    const [first] = await client.execute(UPDATE_RECORD, [JSON.stringify({ price: 20 }), 2, 'Dish', 'd1', 1]);
    assert.equal(first.affectedRows, 1, 'the first writer should have won');

    const [second] = await client.execute(UPDATE_RECORD, [JSON.stringify({ price: 30 }), 3, 'Dish', 'd1', 1]);
    assert.equal(second.affectedRows, 0, 'the stale writer was not refused');

    const [[row]] = await client.execute('SELECT version, data FROM manus_records WHERE id = ?', ['d1']);
    assert.equal(row.version, 2);
    assert.equal(JSON.parse(row.data).price, 20, 'the stale write landed anyway');

    // A delete holding the same stale version loses in the same way.
    const [staleDelete] = await client.execute(DELETE_RECORD, ['Dish', 'd1', 1]);
    assert.equal(staleDelete.affectedRows, 0);
  });
});

test('an update that writes the values already there is not a conflict', needsServer, async () => {
  // MySQL's own default for an UPDATE is to report rows *changed*, so without the
  // FOUND_ROWS capability a no-op UPDATE comes back as 0 and the caller is told, wrongly,
  // that somebody else got there first. mysql2 enables the flag by default, which is what
  // this case is standing on -- if that default ever changes, this goes red before a
  // generated product starts inventing version conflicts.
  await withDatabase(async client => {
    await client.execute(INSERT_RECORD, ['Dish', 'd1', 'u1', 't1', '{}', 1, 1]);
    const [same] = await client.execute(
      'UPDATE manus_records SET tenant_id = ? WHERE entity = ? AND id = ?',
      ['t1', 'Dish', 'd1'],
    );
    assert.equal(same.affectedRows, 1, 'a matched-but-unchanged row reported as unmatched');
    assert.equal(same.changedRows, 0);
  });
});

test('a rolled-back transaction leaves the record, the trash and the audit as they were', needsServer, async () => {
  await withDatabase(async client => {
    await client.execute(INSERT_RECORD, ['Dish', 'keep', 'u1', 't1', '{}', 1, 1]);
    await client.execute(INSERT_AUDIT, ['a0', 'Dish', 'keep', 'create', 'u1', 1, '{}']);

    await client.beginTransaction();
    await client.execute(INSERT_RECORD, ['Dish', 'ghost', 'u1', 't1', '{}', 2, 2]);
    await client.execute(UPDATE_RECORD, [JSON.stringify({ x: 1 }), 3, 'Dish', 'keep', 1]);
    await client.execute('INSERT INTO manus_trash (entity,id,snapshot,deleted_by,deleted_at) VALUES (?,?,?,?,?)', ['Dish', 'keep', '{}', 'u1', 3]);
    await client.execute(INSERT_AUDIT, ['a1', 'Dish', 'keep', 'update', 'u1', 3, '{}']);
    // Visible inside the transaction...
    const [[mid]] = await client.execute('SELECT COUNT(*) AS n FROM manus_records');
    assert.equal(Number(mid.n), 2);
    await client.rollback();

    const [records] = await client.query('SELECT id, version FROM manus_records ORDER BY id');
    assert.deepEqual(records.map(row => row.id), ['keep'], 'the rolled-back insert survived');
    assert.equal(records[0].version, 1, 'the rolled-back update survived');
    const [trash] = await client.query('SELECT id FROM manus_trash');
    assert.deepEqual(trash, []);
    const [audit] = await client.query('SELECT id FROM manus_audit ORDER BY rowid');
    assert.deepEqual(audit.map(row => row.id), ['a0'], 'the rolled-back audit row survived');
  });
});

test('platform DDL inside a transaction does not commit it out from under the caller', needsServer, async () => {
  // `credential-store.ts` wraps its seeding in `this.transaction(...)` and opens that block
  // with `CREATE TABLE IF NOT EXISTS manus_credentials`. On MySQL, DDL commits the open
  // transaction implicitly -- so on the naive port, a failure halfway through credential
  // seeding would leave half the rows behind. Stripping the statement (it is already
  // created, correctly, by `mysqlSchemaStatements`) is what keeps the block atomic.
  const seeding = `CREATE TABLE IF NOT EXISTS manus_credentials (
      identifier TEXT PRIMARY KEY, password_hash TEXT NOT NULL, pin_hash TEXT NOT NULL,
      credential_version INTEGER NOT NULL DEFAULT 1
    ); CREATE TABLE IF NOT EXISTS manus_security_audit (
      id TEXT PRIMARY KEY, actor_id TEXT NOT NULL, identifier TEXT NOT NULL,
      action TEXT NOT NULL, at INTEGER NOT NULL
    );`;
  assert.deepEqual(stripPlatformSchema(seeding), [], 'the seeding DDL still reaches the server');

  await withDatabase(async client => {
    await client.beginTransaction();
    for (const statement of stripPlatformSchema(seeding)) await client.query(statement);
    await client.execute('INSERT INTO manus_credentials (identifier, password_hash, pin_hash) VALUES (?, ?, ?)', ['a@x', 'h', '']);
    await client.rollback();
    const [rows] = await client.query('SELECT identifier FROM manus_credentials');
    assert.deepEqual(rows, [], 'the credential row was committed by the DDL');
  });

  // And the control: run the DDL unstripped and the same rollback loses its meaning.
  await withDatabase(async client => {
    await client.beginTransaction();
    await client.query('CREATE TABLE IF NOT EXISTS manus_probe_ddl_commit (id INT PRIMARY KEY)');
    await client.execute('INSERT INTO manus_credentials (identifier, password_hash, pin_hash) VALUES (?, ?, ?)', ['b@x', 'h', '']);
    await client.rollback();
    const [rows] = await client.query('SELECT identifier FROM manus_credentials');
    assert.deepEqual(rows.map(row => row.identifier), ['b@x'], 'MySQL no longer commits on DDL; the strip may be unnecessary');
  });
});

test('row scope and tenant filter select on the columns, not on trust', needsServer, async () => {
  await withDatabase(async client => {
    const rows = [
      ['Order', 'o1', 'chef-1', 'branch-north', '{}', 1, 1],
      ['Order', 'o2', 'chef-2', 'branch-north', '{}', 2, 2],
      ['Order', 'o3', 'chef-1', 'branch-south', '{}', 3, 3],
      ['Order', 'o4', null, null, '{}', 4, 4],
    ];
    for (const row of rows) await client.execute(INSERT_RECORD, row);

    // Tenant scope: the shape `manus_records_tenant` indexes, and the shape the Postgres
    // lane compiles into an RLS `using (...)`.
    const [north] = await client.execute(
      'SELECT id FROM manus_records WHERE entity = ? AND tenant_id = ? ORDER BY id',
      ['Order', 'branch-north'],
    );
    assert.deepEqual(north.map(row => row.id), ['o1', 'o2']);

    // Row-level scope: `record.owner == user.id`.
    const [mine] = await client.execute(
      'SELECT id FROM manus_records WHERE entity = ? AND owner_id = ? ORDER BY id',
      ['Order', 'chef-1'],
    );
    assert.deepEqual(mine.map(row => row.id), ['o1', 'o3']);

    // Both at once, which is what a scoped read in a multi-tenant product actually asks.
    const [both] = await client.execute(
      'SELECT id FROM manus_records WHERE entity = ? AND tenant_id = ? AND owner_id = ? ORDER BY id',
      ['Order', 'branch-north', 'chef-1'],
    );
    assert.deepEqual(both.map(row => row.id), ['o1']);

    // A tenant id that differs only in case is a different tenant. Under the server's
    // default collation this query would hand `Branch-North` every row of `branch-north`,
    // which is a tenant boundary failing open.
    const [wrongCase] = await client.execute(
      'SELECT id FROM manus_records WHERE entity = ? AND tenant_id = ?',
      ['Order', 'Branch-North'],
    );
    assert.deepEqual(wrongCase, [], 'the tenant filter folded case and crossed the boundary');

    // An unstamped row belongs to no tenant and is not swept up by a scoped read.
    const [unstamped] = await client.execute(
      'SELECT id FROM manus_records WHERE entity = ? AND tenant_id IS NULL',
      ['Order'],
    );
    assert.deepEqual(unstamped.map(row => row.id), ['o4']);
  });
});

test('every write leaves its audit row, readable in the order the product reads it', needsServer, async () => {
  await withDatabase(async client => {
    await client.execute(INSERT_RECORD, ['Order', 'o1', 'u1', 't1', '{}', 1, 1]);
    const events = [
      ['e1', 'Order', 'o1', 'create', 'u1', 1000, JSON.stringify({ status: 'new' })],
      ['e2', 'Order', 'o1', 'update', 'u2', 1000, JSON.stringify({ status: 'cooking' })],
      ['e3', 'Order', 'o1', 'transition', 'u2', 2000, JSON.stringify({ status: 'served' })],
      ['e4', 'Order', 'o2', 'create', 'u3', 1500, '{}'],
    ];
    for (const event of events) await client.execute(INSERT_AUDIT, event);

    const [history] = await client.execute(READ_AUDIT, ['Order', 'o1']);
    // e1 and e2 share a timestamp; `ORDER BY at ASC, rowid ASC` is what makes the tie
    // resolve to insertion order rather than to whatever the storage engine felt like.
    assert.deepEqual(history.map(row => row.action), ['create', 'update', 'transition']);
    assert.deepEqual(history.map(row => row.actor_id), ['u1', 'u2', 'u2']);
    assert.equal(JSON.parse(history[2].detail).status, 'served');

    // The activity feed's own read: newest first, across entities.
    const [feed] = await client.execute(
      'SELECT id, entity, record_id, action, actor_id, at, detail FROM manus_audit WHERE entity = ? ORDER BY at DESC, id DESC LIMIT ?',
      ['Order', 10],
    );
    assert.deepEqual(feed.map(row => row.id), ['e3', 'e4', 'e2', 'e1']);

    // And the redaction path, which is a plain UPDATE over the same table.
    await client.execute("UPDATE manus_audit SET detail='{}' WHERE entity=? AND record_id=?", ['Order', 'o1']);
    const [redacted] = await client.execute(READ_AUDIT, ['Order', 'o1']);
    assert.deepEqual(redacted.map(row => row.detail), ['{}', '{}', '{}']);
  });
});

test('migrate.ts names the tables a half-provisioned database is missing', needsServer, async () => {
  // The verification half of `db:push`, run against a database that is deliberately short a
  // table: "the statements did not error" is not the same claim as "the schema is there".
  await withDatabase(async (client, name) => {
    await client.query('DROP TABLE manus_outbox');
    const expected = mysqlSchemaTables();
    const [rows] = await client.execute(
      `SELECT TABLE_NAME AS name FROM information_schema.tables
         WHERE TABLE_SCHEMA = DATABASE() AND TABLE_NAME IN (${expected.map(() => '?').join(',')})`,
      expected,
    );
    const present = new Set(rows.map(row => String(row.name).toLowerCase()));
    const missing = expected.filter(table => !present.has(table.toLowerCase()));
    assert.deepEqual(missing, ['manus_outbox'], `checked against ${name}`);
  });
});

// ---------------------------------------------------------------------------------------
// Installation
// ---------------------------------------------------------------------------------------

async function generatedApp() {
  const root = await mkdtemp(path.join(tmpdir(), 'adapter-mysql-'));
  await mkdir(path.join(root, 'server'), { recursive: true });
  await writeFile(
    path.join(root, 'server/routers.ts'),
    "import { router } from './_core/trpc';\n\nexport const appRouter = router({\n});\n",
  );
  await writeFile(
    path.join(root, 'package.json'),
    `${JSON.stringify({ name: 'app', scripts: {}, dependencies: { mysql2: '^3.15.0', '@supabase/supabase-js': '^2.0.0' } }, null, 2)}\n`,
  );
  await writeFile(path.join(root, '.gitignore'), 'node_modules\n');
  return root;
}

const emptyPlan = {
  contractDigest: 'digest',
  entities: [], policies: [], stateMachines: [], actions: [], workflows: [], queries: [],
};

const install = (root, provider) => installDatabaseProvider({
  outputRoot: root,
  providerAdaptersRoot,
  target: { provider, runtimeAuthority: 'server', dialect: provider === 'mysql' ? 'mysql' : 'sqlite' },
  plan: emptyPlan,
  fixturePlan: null,
});

test('installing the MySQL target keeps the driver the app is about to import', async () => {
  const root = await generatedApp();
  const manifest = await install(root, 'mysql');
  const packageJson = JSON.parse(await readFile(path.join(root, 'package.json'), 'utf8'));

  assert.equal(packageJson.dependencies.mysql2, '^3.15.0', 'mysql2 was deleted from the MySQL build');
  assert.equal(packageJson.dependencies['@supabase/supabase-js'], undefined);
  assert.equal(packageJson.scripts['db:push'], 'tsx server/manus-domain/migrate.ts');

  assert.equal(manifest.provider, 'mysql');
  assert.equal(manifest.dialect, 'mysql');
  assert.equal(manifest.provisioningRequired, true);
  assert.deepEqual(manifest.requiredEnvironment.oneOf[0], ['DATABASE_URL']);
  assert.equal(manifest.requiredEnvironment.select.DATABASE_PROVIDER, 'mysql');

  const written = JSON.parse(await readFile(path.join(root, '.manus/provider-manifest.json'), 'utf8'));
  // Through JSON, so the keys the SQLite target leaves `undefined` drop out of both sides.
  assert.deepEqual(written, JSON.parse(JSON.stringify(manifest)));
});

test('the SQLite target is unchanged: no driver, no MySQL manifest keys', async () => {
  const root = await generatedApp();
  const manifest = await install(root, 'local-sqlite');
  const packageJson = JSON.parse(await readFile(path.join(root, 'package.json'), 'utf8'));
  assert.equal(packageJson.dependencies.mysql2, undefined, 'the SQLite build kept a MySQL driver');
  assert.equal(manifest.dialect, undefined);
  assert.equal(manifest.provisioningRequired, undefined);

  // The overlay is for the MySQL target only, so `db:push` here is still SQLite's -- an
  // integrity assertion over a local file, not a remote provisioning step.
  const migrate = await readFile(path.join(root, 'server/manus-domain/migrate.ts'), 'utf8');
  assert.match(migrate, /PRAGMA integrity_check/u, 'the MySQL migrate script reached a SQLite build');

  // `mysql-schema.ts` does come along, because it lives in the shared adapter next to
  // `sql-dialect.ts` -- see the note at the top of that file. Nothing on this target reads
  // it: with `DATABASE_PROVIDER` unset, `database.ts` never reaches the remote branch.
  await stat(path.join(root, 'server/manus-domain/mysql-schema.ts'));
  const database = await readFile(path.join(root, 'server/manus-domain/database.ts'), 'utf8');
  assert.doesNotMatch(
    database.replace(/^\s*(?:\/\/|\*).*$/gmu, ''),
    /applyMysqlSchema|mysqlSchemaStatements/u,
    'the SQLite boot path now runs MySQL DDL',
  );
});

test('the MySQL overlay ships only the files that differ, over a whole local-sqlite install', async () => {
  const root = await generatedApp();
  await install(root, 'mysql');

  // The shared 4000 lines came from local-sqlite, and so did the cross-dialect machinery
  // -- `mysql-schema.ts` among it, because `database.ts` has to be able to import it.
  for (const shared of ['repository.ts', 'router.ts', 'webhooks.ts', 'plan.ts', 'business-rules.ts', 'mysql-schema.ts', 'sql-dialect.ts']) {
    await stat(path.join(root, 'server/manus-domain', shared));
  }

  // `migrate.ts` is the one file the overlay replaces, and it has to be the MySQL one --
  // the SQLite version asserts `PRAGMA integrity_check`, which MySQL rejects.
  const migrate = await readFile(path.join(root, 'server/manus-domain/migrate.ts'), 'utf8');
  // Matched against the code, not the prose: the MySQL script's comments mention `PRAGMA`
  // to explain what it replaced.
  const migrateCode = migrate.split('\n').filter(line => !line.trimStart().startsWith('//')).join('\n');
  assert.doesNotMatch(migrateCode, /PRAGMA/u, 'the SQLite migrate script survived the overlay');
  assert.match(migrateCode, /applyMysqlSchema/u);

  // Small on purpose, and this is the assertion that keeps it that way: anything added to
  // the overlay is a second copy of a file the SQLite target already has, and a file in
  // both directories is a file somebody has to remember to fix twice. Additive machinery
  // that only MySQL reads goes in the shared directory instead.
  const { readdir } = await import('node:fs/promises');
  const overlay = await readdir(overlayDomain);
  assert.deepEqual(overlay, ['migrate.ts'], 'the overlay grew a file that is not a genuine difference');
});
