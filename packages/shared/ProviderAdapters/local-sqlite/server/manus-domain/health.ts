// `GET /api/health` —— 一台部署机上的探针问的那几件事,一次答完。
//
// 「进程活着」不是健康:一个能 200 的进程可能拿着一个只读的库(磁盘满了、卷挂错了)。所以
// `database` 真做一次写读:往 `manus_health_probe` 写一行再读回来,失败就是 `error`,整体 503。
// 其余是运维要看的数:版本(package.json)、启动时长、发件箱积压(没发出去的提醒有几条)、
// Webhook 积压(那张表由 developer 工作流建,找不到就省略)、附件存的是哪一种适配器。
//
// 不鉴权:它是给负载均衡器和容器编排探的,而它答的东西没有一样是记录内容。
import { existsSync, readFileSync } from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { domainDatabase } from './database';
import { storageAdapterName } from './file-storage';

const STARTED_AT = Date.now();

domainDatabase.exec('CREATE TABLE IF NOT EXISTS manus_health_probe (id INTEGER PRIMARY KEY CHECK (id = 1), at INTEGER NOT NULL)');

let cachedVersion: string | null = null;

/** 产品自己的版本号:先看进程的工作目录,再从这个文件往上找 —— 打包后的 `dist/index.js` 在上一层。 */
export function packageVersion(): string {
  if (cachedVersion !== null) return cachedVersion;
  const candidates = [path.resolve(process.cwd(), 'package.json')];
  try {
    let dir = path.dirname(fileURLToPath(import.meta.url));
    for (let depth = 0; depth < 5; depth++) {
      candidates.push(path.join(dir, 'package.json'));
      dir = path.dirname(dir);
    }
  } catch { /* 没有文件 URL 就只看工作目录 */ }
  for (const candidate of candidates) {
    if (!existsSync(candidate)) continue;
    try {
      const parsed = JSON.parse(readFileSync(candidate, 'utf8')) as { version?: unknown };
      if (typeof parsed.version === 'string') { cachedVersion = parsed.version; return cachedVersion; }
    } catch { /* 下一个 */ }
  }
  cachedVersion = '0.0.0';
  return cachedVersion;
}

export type HealthSnapshot = {
  ok: boolean;
  version: string;
  uptimeSeconds: number;
  database: 'ok' | 'error';
  databaseError?: string;
  outboxBacklog?: number;
  webhookBacklog?: number;
  storage: 'local' | 's3';
  checkedAt: number;
};

function probeDatabase(): { status: 'ok' | 'error'; error?: string } {
  try {
    const now = Date.now();
    domainDatabase.prepare('INSERT INTO manus_health_probe (id, at) VALUES (1, ?) ON CONFLICT(id) DO UPDATE SET at = excluded.at').run(now);
    const row = domainDatabase.prepare('SELECT at FROM manus_health_probe WHERE id = 1').get() as { at: number } | undefined;
    if (!row || Number(row.at) !== now) return { status: 'error', error: 'probe row did not read back' };
    return { status: 'ok' };
  } catch (error) {
    return { status: 'error', error: error instanceof Error ? error.message : String(error) };
  }
}

function tableExists(name: string): boolean {
  return Boolean(domainDatabase.prepare("SELECT 1 FROM sqlite_master WHERE type = 'table' AND name = ?").get(name));
}

function count(sql: string, ...values: unknown[]): number | undefined {
  try {
    const row = domainDatabase.prepare(sql).get(...values) as { n: number } | undefined;
    return row ? Number(row.n) : undefined;
  } catch {
    return undefined;
  }
}

/** 发件箱里还没发出去的。表由 integrations.ts 建;没建就是这份产品没有发件箱。 */
function outboxBacklog(): number | undefined {
  if (!tableExists('manus_outbox')) return undefined;
  return count("SELECT COUNT(*) AS n FROM manus_outbox WHERE status = 'pending'");
}

/**
 * Webhook 投递积压。表名属于 developer 工作流,这里不猜死一个名字:找 `manus_webhook` 开头、
 * 带 `status` 列的表,数 `pending` / `retrying`。一张都没有就省略这个键。
 */
function webhookBacklog(): number | undefined {
  const tables = domainDatabase
    .prepare("SELECT name FROM sqlite_master WHERE type = 'table' AND name LIKE 'manus_webhook%'")
    .all() as Array<{ name: string }>;
  let total: number | undefined;
  for (const { name } of tables) {
    const columns = (domainDatabase.prepare(`PRAGMA table_info(${name})`).all() as Array<{ name: string }>).map(column => column.name);
    if (!columns.includes('status')) continue;
    const n = count(`SELECT COUNT(*) AS n FROM ${name} WHERE status IN ('pending', 'retrying')`);
    if (n === undefined) continue;
    total = (total ?? 0) + n;
  }
  return total;
}

export function healthSnapshot(now = Date.now()): HealthSnapshot {
  const database = probeDatabase();
  const outbox = outboxBacklog();
  const webhooks = webhookBacklog();
  return {
    ok: database.status === 'ok',
    version: packageVersion(),
    uptimeSeconds: Math.floor((now - STARTED_AT) / 1000),
    database: database.status,
    ...(database.error ? { databaseError: database.error } : {}),
    ...(outbox !== undefined ? { outboxBacklog: outbox } : {}),
    ...(webhooks !== undefined ? { webhookBacklog: webhooks } : {}),
    storage: storageAdapterName(),
    checkedAt: now,
  };
}

type ExpressLike = {
  get(route: string, handler: (req: unknown, res: { status(code: number): { json(body: unknown): unknown } }) => unknown): unknown;
};

export function registerHealthRoutes(app: ExpressLike): void {
  app.get('/api/health', (_req, res) => {
    const snapshot = healthSnapshot();
    res.status(snapshot.ok ? 200 : 503).json(snapshot);
  });
}
