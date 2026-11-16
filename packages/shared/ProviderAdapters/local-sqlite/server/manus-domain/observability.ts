// 出了事之后,还有没有人知道出了什么事。
//
// 一份跑在别人机器上的产品,它的异常只有两种下场:被 `console.error` 印进一个没人看的
// 终端,或者根本没被印出来 —— 一个 `unhandledRejection` 在 Node 22 上是**默认退出进程**的,
// 而一个被 tRPC 折成 500 的错误连退出都不会,它只在浏览器里变成一句「Internal server error」。
// 两种下场都让「产品坏了」这件事只能由用户来报告。
//
// 这个文件是那条回路:
//
// - `reportError(error, context)` —— 一条错误的唯一入口。配了 `SENTRY_DSN` 就走 Sentry 的
//   **envelope** HTTP 接口(三行 NDJSON,没有 SDK:`@sentry/node` 是 3MB 和一串传递依赖,
//   而它在这里要做的事是一次 POST);没配就追加 `APP_DATA_DIR/errors.log`,按天轮转、留 7 天。
//   Sentry 那一路发不出去时**落回文件** —— 一次网络故障不该顺手把错误本身也弄丢。
// - `installProcessHandlers()` —— `uncaughtException` / `unhandledRejection` 上报,**不退出**。
//   一个后台定时任务里的 rejection 不该把正在被人使用的产品带走。
// - `trpcErrorHook(error, path)` —— tRPC 的 `onError`。业务拒绝(FORBIDDEN、NOT_FOUND、
//   配额不足)不是缺陷,不上报;剩下的才是。
// - `metricsMiddleware()` / `registerMetricsRoutes(app)` —— 请求计数、按路径的 p50/p95、
//   错误数、上次错误时间。`GET /api/metrics`。
// - `recentErrors(limit)` —— 管理界面读最近的错误,不用 ssh 上机器 tail 日志。
//
// 传输可注入(`useErrorTransport`),所以「envelope 长什么样」这件事是被断言的,不是被相信的。
//
// 不 import `../_core/*`,不 import `./repository`,不 import `zod`。
import { createHash, randomUUID } from 'node:crypto';
import { appendFileSync, existsSync, mkdirSync, openSync, readdirSync, readSync, renameSync, rmSync, closeSync, statSync } from 'node:fs';
import path from 'node:path';

// ---------------------------------------------------------------------------------------
// 落点
// ---------------------------------------------------------------------------------------

function dataRoot(): string {
  return process.env.APP_DATA_DIR ? path.resolve(process.env.APP_DATA_DIR) : path.resolve('.data');
}

/** 当天的日志文件。轮转出来的旧文件叫 `errors-YYYY-MM-DD.log`。 */
export function errorLogPath(): string {
  return path.join(dataRoot(), 'errors.log');
}

const ROTATED = /^errors-(\d{4}-\d{2}-\d{2})\.log$/u;

function dayKey(at: number): string {
  return new Date(at).toISOString().slice(0, 10);
}

/** 默认保留天数;`ERROR_LOG_DAYS` 覆盖。`retention.ts` 的策略是同一个旋钮的另一端。 */
export function errorLogDays(): number {
  const raw = Number(process.env.ERROR_LOG_DAYS);
  return Number.isFinite(raw) && raw >= 0 ? Math.floor(raw) : 7;
}

/**
 * 删掉超过 `days` 天的轮转文件。`days <= 0` 是「不清理」,和保留策略里的 0 同义。
 * 返回删掉几个 —— 一个清理动作要能说出它做了什么,否则它和没跑过没有区别。
 */
export function pruneErrorLogs(days = errorLogDays(), now = Date.now()): number {
  if (!Number.isFinite(days) || days <= 0) return 0;
  const root = dataRoot();
  if (!existsSync(root)) return 0;
  const cutoff = dayKey(now - days * 86_400_000);
  let removed = 0;
  for (const name of readdirSync(root)) {
    const day = ROTATED.exec(name)?.[1];
    if (!day || day >= cutoff) continue;
    try { rmSync(path.join(root, name), { force: true }); removed += 1; } catch { /* 已经不在了 */ }
  }
  return removed;
}

/** 当天之前写的那份挪走。写之前做,所以一个不再收到错误的产品不会留下一个跨月的文件。 */
function rotateIfStale(now: number): void {
  const current = errorLogPath();
  if (!existsSync(current)) return;
  let day: string;
  try { day = dayKey(statSync(current).mtimeMs); } catch { return; }
  if (day === dayKey(now)) return;
  const target = path.join(dataRoot(), `errors-${day}.log`);
  try {
    if (existsSync(target)) appendFileSync(target, readTail(current, 8 * 1024 * 1024));
    else renameSync(current, target);
    if (existsSync(current) && existsSync(target) && current !== target) rmSync(current, { force: true });
  } catch { /* 轮转失败就继续往当前文件写:少一次轮转好过丢一条错误 */ }
}

/** 文件尾部最多 `bytes` 字节。整份读进来在一台跑了半年的机器上不是一个选项。 */
function readTail(file: string, bytes: number): string {
  let handle: number | null = null;
  try {
    const size = statSync(file).size;
    const take = Math.min(size, bytes);
    const buffer = Buffer.alloc(take);
    handle = openSync(file, 'r');
    readSync(handle, buffer, 0, take, size - take);
    return buffer.toString('utf8');
  } catch {
    return '';
  } finally {
    if (handle !== null) { try { closeSync(handle); } catch { /* 关不上就算了 */ } }
  }
}

// ---------------------------------------------------------------------------------------
// 一条错误
// ---------------------------------------------------------------------------------------

export type ErrorContext = {
  /** 哪一层报的:`uncaughtException`、`trpc`、`express`、或者调用方自己写的名字。 */
  where?: string;
  /** tRPC 过程名或 HTTP 路径。 */
  path?: string;
  actorId?: string;
  actorRole?: string;
  [key: string]: unknown;
};

export type ErrorReport = {
  id: string;
  at: number;
  name: string;
  message: string;
  stack: string | null;
  context: ErrorContext;
  /** 这条最终落在哪:`sentry`、`file`,或者两条路都没走成。 */
  sink: 'sentry' | 'file' | 'dropped';
};

const RING_MAX = 200;
const ring: ErrorReport[] = [];
let lastErrorAt: number | null = null;
let errorCount = 0;

function normalizeError(error: unknown): { name: string; message: string; stack: string | null } {
  if (error instanceof Error) {
    return { name: error.name || 'Error', message: error.message || String(error), stack: error.stack ?? null };
  }
  if (error && typeof error === 'object') {
    const shaped = error as { name?: unknown; message?: unknown; stack?: unknown };
    if (typeof shaped.message === 'string') {
      return {
        name: typeof shaped.name === 'string' ? shaped.name : 'Error',
        message: shaped.message,
        stack: typeof shaped.stack === 'string' ? shaped.stack : null,
      };
    }
  }
  return { name: 'Error', message: typeof error === 'string' ? error : JSON.stringify(error ?? null), stack: null };
}

// 上下文里可能有人放了一个记录对象。日志不是备份,而一个 4MB 的附件 data URL 进了 errors.log
// 就是把一次错误变成一次磁盘事故。
function trimContext(context: ErrorContext): ErrorContext {
  const out: ErrorContext = {};
  for (const [key, value] of Object.entries(context)) {
    if (value === undefined) continue;
    if (typeof value === 'string') { out[key] = value.length > 500 ? `${value.slice(0, 497)}…` : value; continue; }
    if (typeof value === 'number' || typeof value === 'boolean' || value === null) { out[key] = value; continue; }
    let text: string;
    try { text = JSON.stringify(value) ?? String(value); } catch { text = String(value); }
    out[key] = text.length > 500 ? `${text.slice(0, 497)}…` : text;
  }
  return out;
}

// ---------------------------------------------------------------------------------------
// Sentry envelope
// ---------------------------------------------------------------------------------------

export type SentryTarget = { url: string; dsn: string; publicKey: string; projectId: string; host: string };

/**
 * `https://<publicKey>@<host>/<projectId>` → envelope 端点。
 *
 * 自建 Sentry 的 DSN 可能带路径前缀(`https://key@host/prefix/42`),所以项目 id 取最后一段,
 * 前面的留在路径里。认不出的 DSN 返回 null —— 一个拼错的 DSN 该让这条错误落回文件,而不是
 * 让上报本身抛一个新的错误出来。
 */
export function parseSentryDsn(dsn: string | undefined | null): SentryTarget | null {
  if (!dsn || !dsn.trim()) return null;
  let parsed: URL;
  try { parsed = new URL(dsn.trim()); } catch { return null; }
  const publicKey = parsed.username;
  const segments = parsed.pathname.split('/').filter(Boolean);
  const projectId = segments.pop() ?? '';
  if (!publicKey || !/^\d+$/u.test(projectId)) return null;
  const prefix = segments.length > 0 ? `/${segments.join('/')}` : '';
  return {
    url: `${parsed.protocol}//${parsed.host}${prefix}/api/${projectId}/envelope/?sentry_key=${encodeURIComponent(publicKey)}&sentry_version=7`,
    // 信封头里回填的 DSN 用原来的协议与前缀,不是重新拼一个 https —— 自建 Sentry 有走 http 的。
    dsn: `${parsed.protocol}//${publicKey}@${parsed.host}${prefix}/${projectId}`,
    publicKey,
    projectId,
    host: parsed.host,
  };
}

export type ErrorTransport = (url: string, init: { method: string; headers: Record<string, string>; body: string }) => Promise<{ ok: boolean; status: number; text(): Promise<string> }>;

let transport: ErrorTransport | null = null;

/** 测试用(也给一个想走代理的部署用):换掉发 envelope 的那次 HTTP。 */
export function useErrorTransport(next: ErrorTransport | null): void {
  transport = next;
}

function sentryTarget(): SentryTarget | null {
  return parseSentryDsn(process.env.SENTRY_DSN);
}

/** 一条 envelope 的三行:信封头、条目头、事件本身。导出是为了被断言,不是为了被调用。 */
export function sentryEnvelope(report: ErrorReport, target: SentryTarget): string {
  const sentAt = new Date(report.at).toISOString();
  const event = {
    event_id: report.id,
    timestamp: report.at / 1000,
    platform: 'node',
    level: 'error',
    logger: 'manus-domain',
    environment: process.env.SENTRY_ENVIRONMENT || process.env.NODE_ENV || 'production',
    ...(process.env.SENTRY_RELEASE ? { release: process.env.SENTRY_RELEASE } : {}),
    server_name: process.env.HOSTNAME || undefined,
    transaction: report.context.path,
    exception: {
      values: [{
        type: report.name,
        value: report.message,
        ...(report.stack ? { stacktrace: { frames: [], raw: report.stack } } : {}),
      }],
    },
    tags: {
      ...(report.context.where ? { where: String(report.context.where) } : {}),
      ...(report.context.actorRole ? { role: String(report.context.actorRole) } : {}),
    },
    extra: report.context,
  };
  const header = { event_id: report.id, sent_at: sentAt, dsn: target.dsn };
  const item = { type: 'event', content_type: 'application/json' };
  return `${JSON.stringify(header)}\n${JSON.stringify(item)}\n${JSON.stringify(event)}\n`;
}

async function postEnvelope(report: ErrorReport, target: SentryTarget): Promise<void> {
  const send = transport ?? (globalThis.fetch as unknown as ErrorTransport | undefined);
  if (!send) throw new Error('no fetch available');
  const response = await send(target.url, {
    method: 'POST',
    headers: { 'content-type': 'application/x-sentry-envelope' },
    body: sentryEnvelope(report, target),
  });
  if (!response.ok) throw new Error(`sentry ${response.status}: ${(await response.text().catch(() => '')).slice(0, 200)}`);
}

// ---------------------------------------------------------------------------------------
// 上报
// ---------------------------------------------------------------------------------------

function appendToLog(report: ErrorReport): boolean {
  try {
    mkdirSync(dataRoot(), { recursive: true });
    rotateIfStale(report.at);
    appendFileSync(errorLogPath(), `${JSON.stringify({ ...report, sink: undefined })}\n`);
    pruneErrorLogs(errorLogDays(), report.at);
    return true;
  } catch {
    return false;
  }
}

const inflight = new Set<Promise<unknown>>();

/**
 * 一条错误的唯一入口。**同步**返回那条报告(所以调用方永远拿得到 id 印进响应里),
 * 传输在后台跑 —— 一个上报不该让它报告的那个请求多等一次网络往返。
 *
 * `flushErrorReports()` 等后台那部分,给测试和优雅退出用。
 */
export function reportError(error: unknown, context: ErrorContext = {}, now = Date.now()): ErrorReport {
  const shaped = normalizeError(error);
  const report: ErrorReport = {
    id: randomUUID().replace(/-/gu, ''),
    at: now,
    name: shaped.name,
    message: shaped.message,
    stack: shaped.stack,
    context: trimContext(context),
    sink: 'dropped',
  };
  errorCount += 1;
  lastErrorAt = now;
  const target = sentryTarget();
  if (target) {
    report.sink = 'sentry';
    const pending = postEnvelope(report, target)
      .catch(sendError => {
        // 发不出去就落回文件。丢掉这条错误是这个文件存在的理由的反面。
        report.sink = appendToLog(report) ? 'file' : 'dropped';
        console.warn('[observability] sentry delivery failed, wrote the local log instead',
          sendError instanceof Error ? sendError.message : sendError);
      })
      .finally(() => { inflight.delete(pending); });
    inflight.add(pending);
  } else {
    report.sink = appendToLog(report) ? 'file' : 'dropped';
  }
  ring.unshift(report);
  if (ring.length > RING_MAX) ring.length = RING_MAX;
  return report;
}

/** 后台那部分发完了。 */
export async function flushErrorReports(): Promise<void> {
  while (inflight.size > 0) await Promise.all([...inflight]);
}

/**
 * 最近的错误,新的在前。进程内的环形缓冲不够就去尾读日志文件 —— 一次重启不该让管理界面
 * 变成一张空表,而那正是「刚刚崩过一次」的时候最不该发生的事。
 */
export function recentErrors(limit = 50): ErrorReport[] {
  const take = Math.max(1, Math.min(Math.floor(limit) || 50, RING_MAX));
  const out = ring.slice(0, take);
  if (out.length >= take) return out;
  const seen = new Set(out.map(item => item.id));
  const root = dataRoot();
  const files = [errorLogPath(), ...(existsSync(root) ? readdirSync(root).filter(name => ROTATED.test(name)).sort().reverse().map(name => path.join(root, name)) : [])];
  for (const file of files) {
    if (out.length >= take || !existsSync(file)) continue;
    const lines = readTail(file, 256 * 1024).split('\n').filter(Boolean).reverse();
    for (const line of lines) {
      if (out.length >= take) break;
      try {
        const parsed = JSON.parse(line) as ErrorReport;
        if (!parsed?.id || seen.has(parsed.id)) continue;
        seen.add(parsed.id);
        out.push({ ...parsed, sink: parsed.sink ?? 'file' });
      } catch { /* 半行(写到一半被杀)跳过 */ }
    }
  }
  return out.slice(0, take).sort((left, right) => right.at - left.at);
}

/** 测试用:清空进程内的那份。文件不动 —— 删日志是保留策略的事。 */
export function resetErrorRing(): void {
  ring.length = 0;
  errorCount = 0;
  lastErrorAt = null;
}

// ---------------------------------------------------------------------------------------
// 进程级
// ---------------------------------------------------------------------------------------

type Handlers = { uncaught: (error: unknown) => void; rejection: (reason: unknown) => void };
let installed: Handlers | null = null;

/**
 * 未捕获的异常与未处理的 rejection:上报,**不退出**。
 *
 * Node 的默认行为是把两者都当成致命的。对一个跑在别人机器上的产品,那意味着一个后台
 * sweep 里的 rejection 会把正在被人填的表单一起带走 —— 而那次 sweep 的失败对那个人来说
 * 什么都不是。进程留下,错误被记下来,下一个请求照常。
 *
 * 代价说清楚:一个真的把进程带进坏状态的异常(堆内存耗尽)不会因为这里不退出就变好。
 * `MANUS_EXIT_ON_UNCAUGHT=1` 把默认行为要回去,给一个跑在自动重启的编排下面的部署用。
 */
export function installProcessHandlers(): () => void {
  if (installed) return () => uninstallProcessHandlers();
  const exitOnUncaught = process.env.MANUS_EXIT_ON_UNCAUGHT === '1';
  const uncaught = (error: unknown) => {
    reportError(error, { where: 'uncaughtException' });
    console.error('[observability] uncaught exception', error);
    if (exitOnUncaught) void flushErrorReports().finally(() => process.exit(1));
  };
  const rejection = (reason: unknown) => {
    reportError(reason, { where: 'unhandledRejection' });
    console.error('[observability] unhandled rejection', reason);
  };
  process.on('uncaughtException', uncaught);
  process.on('unhandledRejection', rejection);
  installed = { uncaught, rejection };
  return () => uninstallProcessHandlers();
}

export function uninstallProcessHandlers(): void {
  if (!installed) return;
  process.off('uncaughtException', installed.uncaught);
  process.off('unhandledRejection', installed.rejection);
  installed = null;
}

// ---------------------------------------------------------------------------------------
// tRPC
// ---------------------------------------------------------------------------------------

// 业务拒绝不是缺陷。一个没有权限的人点了一个他看不到的按钮,产品答 FORBIDDEN 是它在正常
// 工作;把这些送进 Sentry 会让真正的缺陷淹死在噪声里,而那是这条回路唯一的失败模式。
const EXPECTED_CODES = new Set([
  'BAD_REQUEST', 'UNAUTHORIZED', 'FORBIDDEN', 'NOT_FOUND', 'CONFLICT', 'PRECONDITION_FAILED',
  'TIMEOUT', 'TOO_MANY_REQUESTS', 'UNPROCESSABLE_CONTENT', 'PAYLOAD_TOO_LARGE', 'METHOD_NOT_SUPPORTED',
  'CLIENT_CLOSED_REQUEST', 'PARSE_ERROR', 'NOT_IMPLEMENTED', 'UNSUPPORTED_MEDIA_TYPE',
]);

/** tRPC 的 `onError`。返回上报了的那条报告,业务拒绝返回 null。 */
export function trpcErrorHook(error: unknown, procedurePath?: string, context: ErrorContext = {}): ErrorReport | null {
  const code = (error as { code?: unknown })?.code;
  if (typeof code === 'string' && EXPECTED_CODES.has(code)) return null;
  const cause = (error as { cause?: unknown })?.cause;
  return reportError(cause instanceof Error ? cause : error, {
    where: 'trpc',
    ...(procedurePath ? { path: procedurePath } : {}),
    ...(typeof code === 'string' ? { code } : {}),
    ...context,
  });
}

// ---------------------------------------------------------------------------------------
// 指标
// ---------------------------------------------------------------------------------------

// 一条路径留最近 500 个耗时。分位数要的是分布不是全量,而一个无界数组在一台跑了一周的
// 机器上就是一次内存泄漏 —— 这个文件的整个理由是「别让产品坏掉」,它自己更不能是那个原因。
const SAMPLES_PER_PATH = 500;
const MAX_PATHS = 200;

type PathMetric = { count: number; errors: number; totalMs: number; samples: number[] };

const paths = new Map<string, PathMetric>();
let requests = 0;
let responseErrors = 0;
let startedAt = Date.now();

/**
 * 一条路径的**形状**,不是它的实例。`/api/files/9f2c…` 和 `/api/files/1ab0…` 是同一条路径;
 * 不归一化的话 p95 会按每个 id 各算一份,而那张表每天长一万行。
 */
export function metricPath(raw: string): string {
  const [withoutQuery] = String(raw ?? '/').split('?');
  const normalized = withoutQuery
    .replace(/\/[0-9a-f]{8,}(?=\/|$)/giu, '/:id')
    .replace(/\/\d+(?=\/|$)/gu, '/:id')
    .replace(/\/[0-9a-zA-Z_-]{21,}(?=\/|$)/gu, '/:id');
  return normalized.length > 120 ? `${normalized.slice(0, 117)}…` : normalized || '/';
}

export function observeRequest(rawPath: string, durationMs: number, statusCode: number): void {
  requests += 1;
  if (statusCode >= 500) responseErrors += 1;
  const key = paths.size >= MAX_PATHS && !paths.has(metricPath(rawPath)) ? '(other)' : metricPath(rawPath);
  const metric = paths.get(key) ?? { count: 0, errors: 0, totalMs: 0, samples: [] };
  metric.count += 1;
  metric.totalMs += durationMs;
  if (statusCode >= 500) metric.errors += 1;
  metric.samples.push(durationMs);
  if (metric.samples.length > SAMPLES_PER_PATH) metric.samples.shift();
  paths.set(key, metric);
}

function quantile(sorted: number[], fraction: number): number {
  if (sorted.length === 0) return 0;
  const at = Math.min(sorted.length - 1, Math.max(0, Math.ceil(fraction * sorted.length) - 1));
  return Math.round(sorted[at] * 100) / 100;
}

export type MetricsSnapshot = {
  uptimeSeconds: number;
  requests: number;
  responseErrors: number;
  reportedErrors: number;
  lastErrorAt: number | null;
  paths: Array<{ path: string; count: number; errors: number; p50: number; p95: number; avg: number }>;
};

export function metricsSnapshot(now = Date.now()): MetricsSnapshot {
  return {
    uptimeSeconds: Math.floor((now - startedAt) / 1000),
    requests,
    responseErrors,
    reportedErrors: errorCount,
    lastErrorAt,
    paths: [...paths.entries()]
      .map(([key, metric]) => {
        const sorted = [...metric.samples].sort((left, right) => left - right);
        return {
          path: key,
          count: metric.count,
          errors: metric.errors,
          p50: quantile(sorted, 0.5),
          p95: quantile(sorted, 0.95),
          avg: Math.round((metric.totalMs / metric.count) * 100) / 100,
        };
      })
      .sort((left, right) => right.count - left.count),
  };
}

export function resetMetrics(now = Date.now()): void {
  paths.clear();
  requests = 0;
  responseErrors = 0;
  startedAt = now;
}

type MiddlewareRequest = { path?: string; originalUrl?: string; url?: string; method?: string };
type MiddlewareResponse = { statusCode?: number; on(event: string, listener: () => void): unknown };

/**
 * Express 中间件:一条请求花了多久,答了几号。挂在路由**之前**。
 *
 * 计时到 `finish`(响应写完)而不是到处理函数返回:一个流式导出的处理函数几毫秒就返回了,
 * 而它真正占住连接的是后面那三十秒。
 */
export function metricsMiddleware() {
  return function metrics(req: MiddlewareRequest, res: MiddlewareResponse, next: () => void): void {
    const started = performance.now();
    let recorded = false;
    const done = () => {
      if (recorded) return;
      recorded = true;
      observeRequest(req.path ?? req.originalUrl ?? req.url ?? '/', performance.now() - started, Number(res.statusCode ?? 0));
    };
    res.on('finish', done);
    // 客户端半路走了也要记一笔,否则一条永远超时的路径在这张表上是不存在的。
    res.on('close', done);
    next();
  };
}

type MetricsExpress = {
  get(route: string, handler: (req: { headers: Record<string, string | string[] | undefined> }, res: { status(code: number): { json(body: unknown): unknown } }) => unknown): unknown;
};

/**
 * `GET /api/metrics`。
 *
 * 和 `/api/health` 一样默认不鉴权 —— 它答的是计数与耗时,没有一样是记录内容,而一个要票据
 * 才能读的指标端点在多数编排里等于没有指标。要关上就设 `METRICS_TOKEN`,那之后它要
 * `Authorization: Bearer <token>`;比较用等长的摘要,不用字符串比较。
 */
export function registerMetricsRoutes(app: MetricsExpress): void {
  app.get('/api/metrics', (req, res) => {
    const expected = process.env.METRICS_TOKEN?.trim();
    if (expected) {
      const header = req.headers.authorization;
      const presented = /^Bearer\s+(\S+)$/iu.exec(Array.isArray(header) ? header[0] ?? '' : header ?? '')?.[1] ?? '';
      const digest = (value: string) => createHash('sha256').update(value).digest('hex');
      if (digest(presented) !== digest(expected)) {
        res.status(401).json({ error: 'metrics token required' });
        return;
      }
    }
    res.status(200).json(metricsSnapshot());
  });
}
