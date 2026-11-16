import { mkdirSync } from 'node:fs';
import path from 'node:path';
import type { SchemaFacts, SqlDialect } from './sql-dialect.ts';
import { collectSchemaFacts, mergeSchemaFacts, normalizeParameters, translateStatement, translateScript } from './sql-dialect.ts';
import { createSyncSqlClient, resolveConnectionConfig } from './sql-bridge.ts';
import { stripPlatformSchema } from './mysql-schema.ts';

type SQLiteStatement = {
  run(...values: unknown[]): { changes: number | bigint };
  get(...values: unknown[]): unknown;
  all(...values: unknown[]): unknown[];
};
type SQLiteDatabase = {
  exec(source: string): void;
  prepare(source: string): SQLiteStatement;
  // The driver's own answer to "is a transaction open right now", which is the only one
  // that sees a `BEGIN` this module did not issue -- seeding opens one directly. Read by
  // `inTransaction` in `repository.ts`; nesting `BEGIN IMMEDIATE` is an error, not a no-op.
  readonly isTransaction: boolean;
};
type SQLiteModule = { DatabaseSync: new (file: string) => SQLiteDatabase };

/**
 * Which database this app was generated against.
 *
 * The three values are the ones `scripts/database-target.mjs` resolves from the user's prompt, so
 * the environment variable and the manifest in `.manus/provider-manifest.json` spell the target
 * the same way. Unset means `local-sqlite`, and on that path nothing below runs: the SQL is not
 * translated, no worker is started, and the object exported from here is the `node:sqlite` handle
 * itself. A generated app that says nothing about databases behaves exactly as it did before this
 * file grew a second branch.
 */
const provider = (process.env.DATABASE_PROVIDER?.trim() || 'local-sqlite') as 'local-sqlite' | 'mysql' | 'supabase-postgres';

function openLocalSqlite(): SQLiteDatabase {
  const sqlite = process.getBuiltinModule('node:sqlite') as SQLiteModule | undefined;
  if (!sqlite) throw new Error('Local SQLite requires Node.js 22.13 or newer');

  const dataRoot = process.env.APP_DATA_DIR
    ? path.resolve(process.env.APP_DATA_DIR)
    : path.resolve('.data');

  mkdirSync(dataRoot, { recursive: true });

  const databasePath = process.env.VITEST ? ':memory:' : path.join(dataRoot, 'app.sqlite');
  const database = new sqlite.DatabaseSync(databasePath);
  // Concurrent first-start connections may contend while enabling WAL, before migrations.
  database.exec('PRAGMA busy_timeout = 5000');
  database.exec('PRAGMA foreign_keys = ON');
  // SQLite can return SQLITE_BUSY during the journal-mode lock upgrade without
  // invoking its busy handler. Retry only that initialization statement, bounded
  // by a monotonic deadline; unrelated SQL/configuration errors still fail fast.
  const journalDeadline = performance.now() + 5000;
  const journalWait = new Int32Array(new SharedArrayBuffer(4));
  while (true) {
    try { database.exec('PRAGMA journal_mode = WAL'); break; }
    catch (error) {
      if ((error as { errcode?: number }).errcode !== 5 || performance.now() >= journalDeadline) throw error;
      Atomics.wait(journalWait, 0, 0, Math.min(25, journalDeadline - performance.now()));
    }
  }
  return database;
}

/**
 * The same three methods, backed by MySQL or PostgreSQL through the synchronous bridge.
 *
 * Two things have to be reproduced here that `node:sqlite` supplies for free.
 *
 * The first is `isTransaction`. There is no driver-side answer to borrow, so this tracks it from
 * the statements that pass through -- which is sound, because every `BEGIN`, `COMMIT`, `SAVEPOINT`
 * and `RELEASE` in this adapter goes through `exec`.
 *
 * The second is SQLite's rule that a bare `SAVEPOINT` outside a transaction *opens* one, and that
 * releasing the outermost savepoint commits it. `pg` rejects a savepoint outside a transaction
 * block outright, so without this the demo seeder and the SAVEPOINT-wrapped tests would fail on
 * PostgreSQL and quietly do nothing on MySQL.
 */
function openRemote(target: 'mysql' | 'supabase-postgres'): SQLiteDatabase {
  const dialect: SqlDialect = target === 'mysql' ? 'mysql' : 'postgres';
  const client = createSyncSqlClient({
    driver: dialect,
    config: resolveConnectionConfig(target, process.env),
  });

  // Grows as DDL goes by: which columns are indexed (so `TEXT` gets an indexable width) and what
  // each table's primary key is (so `INSERT OR REPLACE` has a conflict target).
  let facts: SchemaFacts = {};
  let transactionDepth = 0;
  const savepoints: string[] = [];
  let openedForSavepoint = false;

  const savepointName = (sql: string): string => {
    const match = /(?:SAVEPOINT|TO)\s+(?:SAVEPOINT\s+)?([A-Za-z_][A-Za-z0-9_$]*)/i.exec(sql);
    return match ? match[1] : '';
  };

  const send = (sql: string, params: readonly unknown[], mode: 'run' | 'get' | 'all'): unknown => {
    const values = normalizeParameters(params, dialect);
    if (mode === 'get') return client.get(sql, values);
    if (mode === 'all') return client.all(sql, values);
    return client.run(sql, values);
  };

  /** Runs one already-translated statement and keeps the transaction bookkeeping honest. */
  const dispatch = (statement: { sql: string; kind: string; skipped: boolean }, params: readonly unknown[], mode: 'run' | 'get' | 'all'): unknown => {
    if (statement.skipped) return mode === 'all' ? [] : mode === 'get' ? undefined : { changes: 0 };

    if (statement.kind === 'savepoint' && transactionDepth === 0) {
      client.run(dialect === 'mysql' ? 'START TRANSACTION' : 'BEGIN', []);
      transactionDepth = 1;
      openedForSavepoint = true;
    }

    const result = send(statement.sql, params, mode);

    if (statement.kind === 'begin') transactionDepth = 1;
    else if (statement.kind === 'commit' || statement.kind === 'rollback') {
      transactionDepth = 0;
      savepoints.length = 0;
      openedForSavepoint = false;
    } else if (statement.kind === 'savepoint') {
      savepoints.push(savepointName(statement.sql));
    } else if (statement.kind === 'release') {
      const name = savepointName(statement.sql);
      const at = savepoints.lastIndexOf(name);
      if (at !== -1) savepoints.length = at;
      // SQLite commits when the outermost savepoint is released. Mirror it, but only when this
      // module is the one that opened the transaction -- a `BEGIN` from the caller stays theirs.
      if (!savepoints.length && openedForSavepoint) {
        client.run('COMMIT', []);
        transactionDepth = 0;
        openedForSavepoint = false;
      }
    } else if (statement.kind === 'rollback-to') {
      const at = savepoints.lastIndexOf(savepointName(statement.sql));
      if (at !== -1) savepoints.length = at + 1;
    }
    return result;
  };

  return {
    exec(source: string): void {
      // 平台表的建表语句在远端库上**不执行**,由 `db:push`(各 provider 自己的 `migrate.ts`)建。
      //
      // 领域层每个模块在加载时就 `CREATE TABLE IF NOT EXISTS manus_…`,那是给 SQLite 写的 DDL;
      // 逐句翻译过去语法能过、语义不对,而 `IF NOT EXISTS` 让第二次运行静默跳过 —— 于是一个漏跑
      // 迁移的部署会带着一批「像那么回事」的表跑起来。真库上量到的三条后果:`manus_audit` 没有
      // `rowid` 列(webhook 首次扫描即报 Unknown column);`manus_records.id` 落成
      // `utf8mb4_general_ci`,只差大小写的两个 id 塌成一行(实测 ER_DUP_ENTRY);`tenant_id`
      // 落成 `longtext`,索引建不出来且 `WHERE tenant_id='Branch-North'` 会命中
      // `branch-north` 的每一行 —— **租户边界失效**。
      //
      // 仍然收进 `facts`:后面的 `INSERT OR REPLACE` 要靠这些 DDL 才知道主键是什么。
      facts = mergeSchemaFacts(facts, collectSchemaFacts(source));
      for (const statement of stripPlatformSchema(source)) {
        for (const translated of translateScript(statement, dialect, facts)) {
          dispatch(translated, [], 'run');
        }
      }
    },
    prepare(source: string): SQLiteStatement {
      // Translated on first use rather than here: `INSERT OR REPLACE` needs its table's primary
      // key, and a statement can be prepared before the DDL that would have taught us one.
      let translated: { sql: string; kind: string; skipped: boolean } | undefined;
      const ready = () => (translated ??= translateStatement(source, dialect, facts));
      return {
        run(...values: unknown[]) { return dispatch(ready(), values, 'run') as { changes: number }; },
        get(...values: unknown[]) { return dispatch(ready(), values, 'get'); },
        all(...values: unknown[]) { return dispatch(ready(), values, 'all') as unknown[]; },
      };
    },
    get isTransaction(): boolean { return transactionDepth > 0; },
  };
}

if (provider !== 'local-sqlite' && provider !== 'mysql' && provider !== 'supabase-postgres') {
  throw new Error(
    `DATABASE_PROVIDER_INVALID: ${String(provider)} is not a database target. Use local-sqlite, mysql or supabase-postgres.`,
  );
}

export const domainDatabase: SQLiteDatabase = provider === 'local-sqlite' ? openLocalSqlite() : openRemote(provider);

domainDatabase.exec(`
  CREATE TABLE IF NOT EXISTS manus_autonumber_reservations (
    scope TEXT NOT NULL, value TEXT NOT NULL, PRIMARY KEY (scope,value)
  );
  CREATE TABLE IF NOT EXISTS manus_eval_subjects (
    identifier TEXT PRIMARY KEY,
    entity TEXT NOT NULL,
    row_id TEXT NOT NULL
  );
  CREATE TABLE IF NOT EXISTS manus_trash (
    entity TEXT NOT NULL, id TEXT NOT NULL, snapshot TEXT NOT NULL,
    deleted_by TEXT NOT NULL, deleted_at INTEGER NOT NULL,
    PRIMARY KEY (entity,id)
  );
  CREATE TABLE IF NOT EXISTS manus_records (
    entity TEXT NOT NULL,
    id TEXT NOT NULL,
    owner_id TEXT,
    tenant_id TEXT,
    version INTEGER NOT NULL DEFAULT 1,
    data TEXT NOT NULL,
    created_at INTEGER NOT NULL,
    updated_at INTEGER NOT NULL,
    PRIMARY KEY (entity, id)
  );
  CREATE INDEX IF NOT EXISTS manus_records_entity_updated
    ON manus_records(entity, updated_at DESC);
  CREATE INDEX IF NOT EXISTS manus_records_tenant
    ON manus_records(entity, tenant_id);

  CREATE TABLE IF NOT EXISTS manus_seed_history (
    seed_key TEXT PRIMARY KEY,
    applied_at INTEGER NOT NULL
  );
  CREATE TABLE IF NOT EXISTS manus_audit (
    id TEXT PRIMARY KEY,
    entity TEXT NOT NULL,
    record_id TEXT NOT NULL,
    action TEXT NOT NULL,
    actor_id TEXT NOT NULL,
    at INTEGER NOT NULL,
    detail TEXT NOT NULL
  );
  CREATE INDEX IF NOT EXISTS manus_audit_at
    ON manus_audit(at DESC, id DESC);
  CREATE INDEX IF NOT EXISTS manus_audit_entity_at
    ON manus_audit(entity, at DESC, id DESC);
`);
