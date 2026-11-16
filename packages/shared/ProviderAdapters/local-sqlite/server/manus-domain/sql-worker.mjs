// The async half of the synchronous bridge. Runs in a worker thread; the main thread blocks in
// `Atomics.wait` until this file answers. See `sql-bridge.ts` for why.
//
// Plain `.mjs` on purpose. It is never imported by any `.ts` module -- `sql-bridge.ts` hands its
// URL to `new Worker(...)` -- so no type checker has to resolve it, and it can use `await` at the
// top of a handler without the domain layer learning about promises.
//
// It knows nothing about SQL dialects. Everything it receives has already been translated; its
// whole job is: hold one connection, run one statement at a time on it, and shape three drivers'
// very different answers into one `{ rows, changes, lastInsertRowid }`.

import { parentPort, workerData } from 'node:worker_threads';

const { port, signal, driver: driverSpec, config } = workerData;
const flags = new Int32Array(signal);

const READY = 0;      // 0 = main is waiting, 1 = a response is sitting in the port
const STATE = 1;      // 0 = starting, 1 = running, 2 = gone

// A worker that dies mid-statement would otherwise leave the main thread in `Atomics.wait` until
// the deadline. Waking it here turns a 30-second hang into an immediate, accurate error.
process.on('exit', () => {
  Atomics.store(flags, STATE, 2);
  Atomics.store(flags, READY, 1);
  Atomics.notify(flags, READY);
});

/* ------------------------------------------------------------------ driver: mysql2 */

async function createMysqlDriver(settings) {
  const mysql = await importDriver('mysql2/promise', 'mysql2', 'mysql');
  const connection = await mysql.createConnection({
    ...settings,
    // Every timestamp in this schema is a millisecond `Date.now()`, stored in BIGINT. Without
    // this, mysql2 narrows through a double and hands back a number that is not the one stored.
    supportBigNumbers: true,
    bigNumberStrings: false,
    multipleStatements: false,
    charset: 'utf8mb4',
    // `FOUND_ROWS` 显式打开,不靠 mysql2 的默认。没有它时 MySQL 的 `affectedRows` 数的是「真的
    // 变了几行」,而 `repository.ts` 拿这个数当乐观锁的答复 —— 一次把字段写成同样值的更新会数出
    // 0,被读成「版本对不上,有人抢先改了」,而实际上什么都没发生。SQLite 的 `changes` 数的是
    // 匹配到几行,`FOUND_ROWS` 正是让 MySQL 也这么数。
    flags: ['+FOUND_ROWS'],
  });
  return {
    async query(sql, params) {
      // `execute` prepares; `query` does not. Statements MySQL refuses to prepare -- START
      // TRANSACTION, SAVEPOINT, most DDL -- carry no parameters, so the split falls out cleanly.
      const [result] = params.length ? await connection.execute(sql, params) : await connection.query(sql);
      if (Array.isArray(result)) return { rows: result.map(toPlainRow), changes: 0 };
      return {
        rows: [],
        changes: Number(result?.affectedRows ?? 0),
        lastInsertRowid: result?.insertId === undefined ? undefined : Number(result.insertId),
      };
    },
    async close() { await connection.end(); },
  };
}

/* ---------------------------------------------------------------------- driver: pg */

async function createPostgresDriver(settings) {
  const pg = await importDriver('pg', 'pg', 'supabase-postgres');
  const types = pg.types ?? pg.default?.types;
  // `pg` returns int8 as a string, because an int8 does not always fit a double. Every int8 in
  // this schema is a millisecond timestamp, a version counter or a byte size -- all inside
  // Number.MAX_SAFE_INTEGER, and all compared against numbers by the domain layer. Left alone,
  // `Number(row.version) !== version` would be false where SQLite makes it true.
  if (types?.setTypeParser) {
    types.setTypeParser(20, value => Number(value));
    types.setTypeParser(1700, value => Number(value));
  }
  const Client = pg.Client ?? pg.default?.Client;
  const client = new Client(settings);
  await client.connect();
  return {
    async query(sql, params) {
      const result = await client.query({ text: sql, values: params });
      const rows = Array.isArray(result.rows) ? result.rows.map(toPlainRow) : [];
      return { rows, changes: Number(result.rowCount ?? 0) };
    },
    async close() { await client.end(); },
  };
}

/* ------------------------------------------------------------------------- plumbing */

async function importDriver(specifier, packageName, provider) {
  try {
    const module = await import(specifier);
    return module.default ?? module;
  } catch (error) {
    if (error?.code !== 'ERR_MODULE_NOT_FOUND' && error?.code !== 'MODULE_NOT_FOUND') throw error;
    throw new Error(
      `DATABASE_DRIVER_MISSING: DATABASE_PROVIDER=${provider} needs the "${packageName}" package, ` +
      `which is not installed in this app. Add it to package.json dependencies and reinstall. ` +
      `(${error.message})`,
    );
  }
}

/**
 * mysql2 hands back `RowDataPacket` instances and `pg` hands back objects built from a per-query
 * prototype. Both read like plain objects until something structuredClones them across the port,
 * or `Object.keys` meets an inherited property. Copying once, here, is cheaper than finding out.
 */
function toPlainRow(row) {
  if (row === null || typeof row !== 'object') return row;
  const out = {};
  for (const key of Object.keys(row)) {
    const value = row[key];
    out[key] = typeof value === 'bigint'
      ? (value >= BigInt(Number.MIN_SAFE_INTEGER) && value <= BigInt(Number.MAX_SAFE_INTEGER) ? Number(value) : value.toString())
      : value;
  }
  return out;
}

async function openDriver() {
  if (driverSpec === 'mysql') return createMysqlDriver(config);
  if (driverSpec === 'postgres') return createPostgresDriver(config);
  // Anything else is a module specifier exporting `createDriver(config)`. This is how the bridge
  // gets tested without a server, and how a lane can substitute its own client.
  const module = await import(driverSpec);
  const create = module.createDriver ?? module.default?.createDriver ?? module.default;
  if (typeof create !== 'function') {
    throw new Error(`SQL_BRIDGE_DRIVER_INVALID: ${driverSpec} does not export createDriver(config)`);
  }
  const made = await create(config);
  // Checked here so a factory that returns nothing is named as such, rather than surfacing three
  // frames later as "cannot read properties of undefined" against a statement that is fine.
  if (typeof made?.query !== 'function') {
    throw new Error(`SQL_BRIDGE_DRIVER_INVALID: createDriver(config) from ${driverSpec} returned no query(sql, params)`);
  }
  return made;
}

// Opening is itself async, so the first request waits on this promise rather than on a separate
// handshake. A connection failure therefore surfaces at the first statement, attached to it.
let opening = null;
let driver = null;

function describe(error) {
  if (error instanceof Error) {
    return { message: error.message, name: error.name, code: error.code ?? undefined };
  }
  return { message: String(error), name: 'Error' };
}

function answer(payload) {
  port.postMessage(payload);
  Atomics.store(flags, READY, 1);
  Atomics.notify(flags, READY);
}

parentPort.on('message', request => {
  void (async () => {
    try {
      if (request.op === 'close') {
        if (driver) await driver.close();
        driver = null;
        answer({ ok: true, value: null });
        // Let the response reach the main thread before the thread stops existing.
        setTimeout(() => process.exit(0), 0);
        return;
      }
      if (!driver) {
        opening = opening ?? openDriver();
        driver = await opening;
      }
      const params = Array.isArray(request.params) ? request.params : [];
      const result = await driver.query(request.sql, params);
      if (request.op === 'get') {
        answer({ ok: true, value: { row: result.rows[0] ?? undefined } });
      } else if (request.op === 'all') {
        answer({ ok: true, value: { rows: result.rows } });
      } else {
        answer({ ok: true, value: { changes: result.changes ?? 0, lastInsertRowid: result.lastInsertRowid } });
      }
    } catch (error) {
      // A failed open must not be cached as a successful one; the next statement retries.
      if (!driver) opening = null;
      answer({ ok: false, error: describe(error) });
    }
  })();
});

Atomics.store(flags, STATE, 1);
