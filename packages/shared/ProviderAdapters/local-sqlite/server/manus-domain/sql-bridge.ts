// A synchronous client for an asynchronous database driver.
//
// The domain layer is synchronous -- 221 `domainDatabase.prepare(...).get()` call sites, none of
// which awaits anything -- and `mysql2` and `pg` are not. The options were: rewrite the domain
// layer around promises (which is rewriting the product, since `repository.ts` alone is 280KB of
// authorization, state moves and audit whose control flow is the behaviour), or make the driver
// look synchronous. This is the second one.
//
// How: the driver runs in a worker thread. The main thread posts a request, then parks in
// `Atomics.wait` on a `SharedArrayBuffer` until the worker stores a flag and notifies. The answer
// itself travels over a `MessageChannel` and is collected with `receiveMessageOnPort`, which does
// not need the main thread's event loop to have run.
//
// Is blocking the event loop acceptable? It is what the product already does. `node:sqlite`'s
// `DatabaseSync` blocks the loop for the whole of every query; this replaces one blocking call
// with another. The cost that is genuinely new is the round trip -- roughly 0.1ms of thread
// handoff on top of the query -- and a network database's latency dwarfs it.
//
// What this file does not do: translate SQL. Everything it sends has already been through
// `sql-dialect.ts`. Keeping the worker ignorant of dialects is what lets a test drive the bridge
// with an in-memory driver and still be testing the bridge.

import { Worker, receiveMessageOnPort, MessageChannel } from 'node:worker_threads';

export type BridgeDriver = 'mysql' | 'postgres' | (string & {});

export type BridgeOptions = {
  /** `mysql`, `postgres`, or a module specifier exporting `createDriver(config)`. */
  driver: BridgeDriver;
  /** Handed to the driver untouched. Never logged by this module. */
  config: Record<string, unknown>;
  /** How long one statement may take before the wait is abandoned. */
  timeoutMs?: number;
};

export type RunResult = { changes: number; lastInsertRowid?: number };

export type SyncSqlClient = {
  exec(sql: string): void;
  run(sql: string, params: readonly unknown[]): RunResult;
  get(sql: string, params: readonly unknown[]): unknown;
  all(sql: string, params: readonly unknown[]): unknown[];
  close(): void;
};

const READY = 0;
const STATE = 1;
/** Longest single `Atomics.wait`, so a killed worker is noticed without polling hard. */
const SLICE_MS = 250;

type WorkerResponse =
  | { ok: true; value: { row?: unknown } | { rows: unknown[] } | RunResult | null }
  | { ok: false; error: { message: string; name?: string; code?: string } };

/**
 * Reads connection settings out of the environment.
 *
 * Exported and pure so a test can check the parsing without a server: getting the port or the
 * database name wrong shows up as a connection error at first request, which is the worst place
 * to discover a typo in an environment variable.
 */
export function resolveConnectionConfig(
  provider: 'mysql' | 'supabase-postgres',
  env: Record<string, string | undefined>,
): Record<string, unknown> {
  const url = env.DATABASE_URL?.trim();

  if (provider === 'supabase-postgres') {
    // `pg` parses a URL better than this module can, and Supabase hands users exactly one.
    if (url) return { connectionString: url, ...(sslSetting(env)) };
    // No URL: let `pg` fall back to PGHOST/PGUSER/PGDATABASE, which is how psql is configured
    // on a machine that already talks to this database.
    return { ...sslSetting(env) };
  }

  if (url) {
    const parsed = parseUrl(url, 'mysql');
    return {
      host: parsed.hostname || '127.0.0.1',
      port: parsed.port ? Number(parsed.port) : 3306,
      user: decodeURIComponent(parsed.username || 'root'),
      password: decodeURIComponent(parsed.password || ''),
      database: decodeURIComponent(parsed.pathname.replace(/^\//, '')),
    };
  }
  const database = env.MYSQL_DATABASE?.trim();
  if (!database) {
    throw new Error(
      'DATABASE_CONFIG_MISSING: DATABASE_PROVIDER=mysql needs either DATABASE_URL (mysql://user:password@host:port/database) or MYSQL_DATABASE with MYSQL_HOST/MYSQL_PORT/MYSQL_USER/MYSQL_PASSWORD',
    );
  }
  return {
    host: env.MYSQL_HOST?.trim() || '127.0.0.1',
    port: Number(env.MYSQL_PORT?.trim() || '3306'),
    user: env.MYSQL_USER?.trim() || 'root',
    password: env.MYSQL_PASSWORD ?? '',
    database,
  };
}

function parseUrl(url: string, expected: string): URL {
  let parsed: URL;
  try {
    parsed = new URL(url);
  } catch {
    throw new Error(`DATABASE_CONFIG_INVALID: DATABASE_URL is not a URL`);
  }
  const scheme = parsed.protocol.replace(/:$/, '');
  if (expected === 'mysql' && scheme !== 'mysql' && scheme !== 'mariadb') {
    throw new Error(`DATABASE_CONFIG_INVALID: DATABASE_PROVIDER=mysql but DATABASE_URL is ${scheme}://`);
  }
  return parsed;
}

function sslSetting(env: Record<string, string | undefined>): Record<string, unknown> {
  // Supabase's pooler requires TLS and presents a certificate this process has no root for, which
  // is the one case where `rejectUnauthorized: false` is the documented answer rather than a
  // shortcut. Opt in explicitly; a local container gets no TLS at all.
  if (env.PGSSLMODE === 'require' || env.DATABASE_SSL === 'require') {
    return { ssl: { rejectUnauthorized: false } };
  }
  return {};
}

/**
 * Starts the worker and returns a client whose every method blocks until the answer is in.
 *
 * The worker is `unref`'d: it must not be the reason a process that has finished its work stays
 * alive. While the main thread is parked in `Atomics.wait` the ref count is irrelevant -- nothing
 * is draining the loop that could decide to exit.
 */
export function createSyncSqlClient(options: BridgeOptions): SyncSqlClient {
  const timeoutMs = options.timeoutMs ?? Number(process.env.SQL_BRIDGE_TIMEOUT_MS ?? '30000');
  const channel = new MessageChannel();
  const signal = new SharedArrayBuffer(8);
  const flags = new Int32Array(signal);
  const worker = new Worker(new URL('./sql-worker.mjs', import.meta.url), {
    workerData: { port: channel.port2, signal, driver: options.driver, config: options.config },
    transferList: [channel.port2],
  });
  worker.unref();
  // An `error` on the worker (a syntax error in the worker file, an OOM) would otherwise be an
  // unhandled event that takes the process down with an unrelated-looking stack.
  let fatal: Error | undefined;
  worker.on('error', error => { fatal = error instanceof Error ? error : new Error(String(error)); });

  let closed = false;

  const request = (op: string, sql: string, params: readonly unknown[]): WorkerResponse => {
    if (closed) throw new Error('SQL_BRIDGE_CLOSED: the database connection was closed');
    if (fatal) throw fatal;
    Atomics.store(flags, READY, 0);
    worker.postMessage({ op, sql, params });

    const deadline = Date.now() + timeoutMs;
    while (Atomics.load(flags, READY) === 0) {
      const remaining = deadline - Date.now();
      if (remaining <= 0) {
        throw new Error(`SQL_BRIDGE_TIMEOUT: no answer in ${timeoutMs}ms for: ${sql.slice(0, 200)}`);
      }
      Atomics.wait(flags, READY, 0, Math.min(remaining, SLICE_MS));
    }
    if (Atomics.load(flags, STATE) === 2) {
      closed = true;
      throw fatal ?? new Error(`SQL_BRIDGE_WORKER_GONE: the database worker exited while running: ${sql.slice(0, 200)}`);
    }
    const delivered = receiveMessageOnPort(channel.port1);
    if (!delivered) throw new Error('SQL_BRIDGE_PROTOCOL: the worker signalled a response it did not send');
    return delivered.message as WorkerResponse;
  };

  const call = (op: string, sql: string, params: readonly unknown[]): WorkerResponse => {
    const response = request(op, sql, params);
    if (response.ok) return response;
    // Rebuilt on this side so the stack points at the domain-layer call site, not at the worker.
    const error = new Error(response.error.message);
    error.name = response.error.name ?? 'Error';
    if (response.error.code) (error as Error & { code?: string }).code = response.error.code;
    throw error;
  };

  return {
    exec(sql) { call('run', sql, []); },
    run(sql, params) { return (call('run', sql, params) as { value: RunResult }).value; },
    get(sql, params) { return (call('get', sql, params) as { value: { row?: unknown } }).value.row; },
    all(sql, params) { return (call('all', sql, params) as { value: { rows: unknown[] } }).value.rows; },
    close() {
      if (closed) return;
      try { call('close', '', []); } catch { /* a worker already gone needs no closing */ }
      closed = true;
      channel.port1.close();
      void worker.terminate();
    },
  };
}
