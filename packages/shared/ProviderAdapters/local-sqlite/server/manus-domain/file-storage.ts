// 附件从 SQLite 里的 data URL 落到对象存储。
//
// 到这里为止,一张 image / file 字段存的是整个 `data:<mime>;name=…;sha256=…;base64,…` 串,
// 也就是文件本体进了 `manus_records.data` 那一列 JSON。列表页每读一行就把整张照片读一遍,
// 备份一次库就是把所有附件复制一遍,而一个 4MB 的合同扫描件让每个 `list` 响应都背着它。
//
// 现在:仓储在 create / update 的**写入点**把 data URL 换成 `/api/files/<id>`,字节按 sha256
// 落到适配器(本地磁盘,或 S3 兼容存储),`manus_files` 记一行引用(哪个实体、哪条记录、哪个
// 字段、谁传的)。读取走 `GET /api/files/:id`,先问「这个请求身份读得到引用它的那条记录吗」。
//
// 三条边界:
// - **兼容旧值。** 库里已有的 data URL 值一个字不动,客户端照旧能显示;它们在下一次被重新
//   提交时才会落盘。没有批量迁移 —— 迁移要在没有请求的窗口里做,这不是一个模块该替运维决定的事。
// - **写入是同步的。** 仓储的 create / update 是同步函数,所以字节总是先同步写进本地 spool
//   (`APP_DATA_DIR/files/<sha256>`);S3 适配器在事务提交之后异步把它搬上去(`flushSpool`),
//   搬成功才改 `location` 并删本地副本。搬不动就留在本地,下一次清理再试,读取两边都认。
// - **删记录不删文件。** 记录进回收站时引用行原样留着;真正删掉不再被任何记录引用的文件
//   是 `retention.ts` 的日常清理(`deleteOrphanFiles`)—— 回收站里的记录被恢复时,它的附件
//   还在。
//
// 不 import `./repository`(仓储 import 这个文件做写入挂钩,静态互相 import 会绕成环);
// 读取鉴权那一半在路由处理函数里动态 import。
import { createHash, createHmac, randomBytes } from 'node:crypto';
import { existsSync, mkdirSync, readdirSync, readFileSync, rmSync, statSync, writeFileSync, renameSync } from 'node:fs';
import { tmpdir } from 'node:os';
import path from 'node:path';
import { domainDatabase } from './database';
import { domainPlan } from './plan';
import { isAdministrator } from './administration';
import { resolveEvalSession } from './eval-session';
import { doorScopeOf } from './persona-authority';
import { DomainRepositoryError } from './error';
import type { DomainActor } from './types';

// ---------------------------------------------------------------------------------------
// 表
// ---------------------------------------------------------------------------------------

domainDatabase.exec(`
  CREATE TABLE IF NOT EXISTS manus_files (
    id TEXT PRIMARY KEY,
    sha256 TEXT NOT NULL,
    mime TEXT NOT NULL,
    size INTEGER NOT NULL,
    name TEXT NOT NULL,
    location TEXT NOT NULL,
    entity TEXT,
    record_id TEXT,
    field TEXT,
    created_by TEXT NOT NULL,
    created_at INTEGER NOT NULL
  );
  CREATE INDEX IF NOT EXISTS manus_files_sha256 ON manus_files(sha256);
  CREATE INDEX IF NOT EXISTS manus_files_record ON manus_files(entity, record_id);
`);

export type StoredFile = {
  id: string;
  sha256: string;
  mime: string;
  size: number;
  name: string;
  /** `local` 或 `s3`。 */
  location: 'local' | 's3';
  entity: string | null;
  recordId: string | null;
  field: string | null;
  createdBy: string;
  createdAt: number;
};

type FileRow = {
  id: string; sha256: string; mime: string; size: number; name: string; location: string;
  entity: string | null; record_id: string | null; field: string | null; created_by: string; created_at: number;
};

function rowToFile(row: FileRow): StoredFile {
  return {
    id: row.id, sha256: row.sha256, mime: row.mime, size: Number(row.size), name: row.name,
    location: row.location === 's3' ? 's3' : 'local',
    entity: row.entity, recordId: row.record_id, field: row.field, createdBy: row.created_by, createdAt: Number(row.created_at),
  };
}

// ---------------------------------------------------------------------------------------
// 策略
// ---------------------------------------------------------------------------------------

/** 单个文件的字节上限;`FILE_MAX_BYTES` 覆盖,默认 10MB。 */
export function fileMaxBytes(): number {
  const raw = Number(process.env.FILE_MAX_BYTES);
  return Number.isFinite(raw) && raw > 0 ? Math.floor(raw) : 10 * 1024 * 1024;
}

const DEFAULT_ALLOWED_MIMES = [
  'image/png', 'image/jpeg', 'image/gif', 'image/webp', 'image/bmp', 'image/avif', 'image/heic', 'image/svg+xml',
  'application/pdf',
  'application/msword', 'application/vnd.openxmlformats-officedocument.wordprocessingml.document',
  'application/vnd.ms-excel', 'application/vnd.openxmlformats-officedocument.spreadsheetml.sheet',
  'application/vnd.ms-powerpoint', 'application/vnd.openxmlformats-officedocument.presentationml.presentation',
  'text/csv', 'application/csv',
];

/** 允许落盘的 MIME 白名单;`FILE_ALLOWED_MIMES`(逗号分隔)覆盖。白名单之外的值留在记录里(兼容路径)。 */
export function allowedMimes(): Set<string> {
  const raw = process.env.FILE_ALLOWED_MIMES;
  if (raw && raw.trim()) return new Set(raw.split(',').map(item => item.trim().toLowerCase()).filter(Boolean));
  return new Set(DEFAULT_ALLOWED_MIMES);
}

/** 记录里一个已落盘附件的值长什么样。 */
export const FILE_URL_PATTERN = /^\/api\/files\/([a-f0-9]{32})$/u;

export function fileIdOf(value: unknown): string | null {
  return typeof value === 'string' ? FILE_URL_PATTERN.exec(value)?.[1] ?? null : null;
}

// ---------------------------------------------------------------------------------------
// data URL
// ---------------------------------------------------------------------------------------

export type ParsedDataUrl = { mime: string; name: string; sha256: string; bytes: Buffer };

/**
 * 解开 `data:<mime>;name=<urlencoded>;sha256=<hex>;base64,<…>`。
 *
 * 只认 base64 的 data URL;`name` 缺了就按 MIME 起一个;`sha256` 参数不信,自己算 —— 校验
 * 器(`upload-values.ts`)已经比过一次,这里算的那份是文件的存储键。
 */
export function parseStorableDataUrl(value: unknown): ParsedDataUrl | null {
  if (typeof value !== 'string' || !value.startsWith('data:')) return null;
  const marker = ';base64,';
  const cut = value.indexOf(marker);
  if (cut < 0) return null;
  const [mime = '', ...params] = value.slice(5, cut).split(';');
  const values: Record<string, string> = {};
  for (const item of params) {
    const at = item.indexOf('=');
    if (at > 0) values[item.slice(0, at)] = item.slice(at + 1);
  }
  const encoded = value.slice(cut + marker.length);
  if (!/^[A-Za-z0-9+/]*={0,2}$/u.test(encoded)) return null;
  const bytes = Buffer.from(encoded, 'base64');
  let name = '';
  try { name = decodeURIComponent(values.name ?? ''); } catch { name = ''; }
  name = name.split(/[\\/]/u).at(-1) ?? '';
  const lower = mime.toLowerCase();
  if (!name) name = `upload.${extensionFor(lower)}`;
  return { mime: lower, name, sha256: createHash('sha256').update(bytes).digest('hex'), bytes };
}

const EXTENSIONS: Record<string, string> = {
  'image/png': 'png', 'image/jpeg': 'jpg', 'image/gif': 'gif', 'image/webp': 'webp', 'image/bmp': 'bmp',
  'image/avif': 'avif', 'image/heic': 'heic', 'image/svg+xml': 'svg', 'application/pdf': 'pdf',
  'application/msword': 'doc', 'application/vnd.openxmlformats-officedocument.wordprocessingml.document': 'docx',
  'application/vnd.ms-excel': 'xls', 'application/vnd.openxmlformats-officedocument.spreadsheetml.sheet': 'xlsx',
  'application/vnd.ms-powerpoint': 'ppt', 'application/vnd.openxmlformats-officedocument.presentationml.presentation': 'pptx',
  'text/csv': 'csv', 'application/csv': 'csv',
};
function extensionFor(mime: string): string {
  return EXTENSIONS[mime] ?? 'bin';
}

// ---------------------------------------------------------------------------------------
// 适配器
// ---------------------------------------------------------------------------------------

const dataRoot = process.env.APP_DATA_DIR
  ? path.resolve(process.env.APP_DATA_DIR)
  : path.resolve('.data');

/** 本地文件目录。vitest 下库是内存的,文件也不落进产品的 `.data`。 */
export function filesRoot(): string {
  return process.env.VITEST ? path.join(tmpdir(), 'manus-files-vitest') : path.join(dataRoot, 'files');
}

function localPath(sha256: string): string {
  return path.join(filesRoot(), sha256);
}

/** 本地磁盘:`APP_DATA_DIR/files/<sha256>`。同样的字节只存一份。 */
export const localAdapter = {
  name: 'local' as const,
  put(sha256: string, bytes: Buffer): void {
    const target = localPath(sha256);
    if (existsSync(target)) return;
    mkdirSync(filesRoot(), { recursive: true });
    // 先写临时名再改名:一次被打断的写不会留下一个名字对、内容缺的文件。
    const temp = `${target}.${process.pid}.${randomBytes(4).toString('hex')}.tmp`;
    writeFileSync(temp, bytes);
    renameSync(temp, target);
  },
  get(sha256: string): Buffer | null {
    const target = localPath(sha256);
    return existsSync(target) ? readFileSync(target) : null;
  },
  delete(sha256: string): void {
    rmSync(localPath(sha256), { force: true });
  },
  exists(sha256: string): boolean {
    return existsSync(localPath(sha256));
  },
};

export type S3Config = {
  endpoint: string;
  region: string;
  bucket: string;
  accessKey: string;
  secretKey: string;
  pathStyle: boolean;
  /** 键前缀,默认 `files/`。 */
  prefix: string;
};

export type FetchLike = (url: string, init: { method: string; headers: Record<string, string>; body?: Uint8Array }) => Promise<{
  ok: boolean; status: number; arrayBuffer(): Promise<ArrayBuffer>; text(): Promise<string>;
}>;

/** 环境变量里的 S3 配置;缺任何一样就是没配。 */
export function s3ConfigFromEnv(env: NodeJS.ProcessEnv = process.env): S3Config | null {
  const endpoint = env.S3_ENDPOINT?.trim();
  const bucket = env.S3_BUCKET?.trim();
  const accessKey = env.S3_ACCESS_KEY?.trim();
  const secretKey = env.S3_SECRET_KEY?.trim();
  if (!endpoint || !bucket || !accessKey || !secretKey) return null;
  return {
    endpoint: endpoint.replace(/\/+$/u, ''),
    region: env.S3_REGION?.trim() || 'us-east-1',
    bucket,
    accessKey,
    secretKey,
    pathStyle: env.S3_PATH_STYLE === undefined ? true : /^(1|true|yes)$/iu.test(env.S3_PATH_STYLE),
    prefix: (env.S3_PREFIX?.trim() || 'files/').replace(/^\/+/u, ''),
  };
}

const EMPTY_SHA256 = createHash('sha256').update('').digest('hex');

function hmac(key: Buffer | string, value: string): Buffer {
  return createHmac('sha256', key).update(value).digest();
}

function amzDate(now: Date): { date: string; stamp: string } {
  const stamp = now.toISOString().replace(/[-:]/gu, '').replace(/\.\d{3}/u, '');
  return { date: stamp.slice(0, 8), stamp };
}

function encodeKey(key: string): string {
  return key.split('/').map(segment => encodeURIComponent(segment).replace(/[!'()*]/gu, c => `%${c.charCodeAt(0).toString(16).toUpperCase()}`)).join('/');
}

/**
 * 一次 SigV4 签名的 S3 请求。无依赖:AWS SDK 在这个模板的 package.json 里,但适配器不该因为
 * 一份没配 S3 的部署而背上 SDK 的启动成本;签名本身只有几十行。
 *
 * 返回签好的 `{ url, headers }`,让调用方(和测试)看得见签名的形状。
 */
export function signS3Request(
  config: S3Config,
  method: 'PUT' | 'GET' | 'DELETE' | 'HEAD',
  key: string,
  body: Uint8Array | null,
  options: { contentType?: string; now?: Date } = {},
): { url: string; headers: Record<string, string> } {
  const endpoint = new URL(config.endpoint);
  const host = config.pathStyle ? endpoint.host : `${config.bucket}.${endpoint.host}`;
  const basePath = endpoint.pathname.replace(/\/+$/u, '');
  const canonicalPath = `${basePath}${config.pathStyle ? `/${config.bucket}` : ''}/${encodeKey(key)}`;
  const url = `${endpoint.protocol}//${host}${canonicalPath}`;
  const { date, stamp } = amzDate(options.now ?? new Date());
  const payloadHash = body && body.length > 0 ? createHash('sha256').update(body).digest('hex') : EMPTY_SHA256;
  const headers: Record<string, string> = {
    host,
    'x-amz-content-sha256': payloadHash,
    'x-amz-date': stamp,
  };
  if (method === 'PUT') {
    headers['content-type'] = options.contentType ?? 'application/octet-stream';
    headers['content-length'] = String(body?.length ?? 0);
  }
  const signedNames = Object.keys(headers).sort();
  const canonicalHeaders = signedNames.map(name => `${name}:${headers[name].trim()}\n`).join('');
  const signedHeaders = signedNames.join(';');
  const canonicalRequest = [method, canonicalPath, '', canonicalHeaders, signedHeaders, payloadHash].join('\n');
  const scope = `${date}/${config.region}/s3/aws4_request`;
  const stringToSign = ['AWS4-HMAC-SHA256', stamp, scope, createHash('sha256').update(canonicalRequest).digest('hex')].join('\n');
  const signingKey = hmac(hmac(hmac(hmac(`AWS4${config.secretKey}`, date), config.region), 's3'), 'aws4_request');
  const signature = createHmac('sha256', signingKey).update(stringToSign).digest('hex');
  headers.authorization = `AWS4-HMAC-SHA256 Credential=${config.accessKey}/${scope}, SignedHeaders=${signedHeaders}, Signature=${signature}`;
  // `host` 由 fetch 自己带;留在签名里,不放进请求头(Node 的 fetch 会拒绝手写的 host)。
  const { host: _host, ...sent } = headers;
  return { url, headers: sent };
}

/** S3 兼容存储。`fetch` 可注入,测试用它看请求的形状。 */
export function s3Adapter(config: S3Config, transport: FetchLike = globalThis.fetch as unknown as FetchLike) {
  const keyOf = (sha256: string) => `${config.prefix}${sha256}`;
  return {
    name: 's3' as const,
    async put(sha256: string, bytes: Buffer, mime: string): Promise<void> {
      const { url, headers } = signS3Request(config, 'PUT', keyOf(sha256), bytes, { contentType: mime });
      const response = await transport(url, { method: 'PUT', headers, body: bytes });
      if (!response.ok) throw new Error(`S3 PUT ${response.status}: ${(await response.text()).slice(0, 200)}`);
    },
    async get(sha256: string): Promise<Buffer | null> {
      const { url, headers } = signS3Request(config, 'GET', keyOf(sha256), null);
      const response = await transport(url, { method: 'GET', headers });
      if (response.status === 404) return null;
      if (!response.ok) throw new Error(`S3 GET ${response.status}`);
      return Buffer.from(await response.arrayBuffer());
    },
    async delete(sha256: string): Promise<void> {
      const { url, headers } = signS3Request(config, 'DELETE', keyOf(sha256), null);
      const response = await transport(url, { method: 'DELETE', headers });
      if (!response.ok && response.status !== 404) throw new Error(`S3 DELETE ${response.status}`);
    },
  };
}

type RemoteAdapter = ReturnType<typeof s3Adapter>;
let remote: RemoteAdapter | null | undefined;
function remoteAdapter(): RemoteAdapter | null {
  if (remote !== undefined) return remote;
  const config = s3ConfigFromEnv();
  remote = config ? s3Adapter(config) : null;
  return remote;
}

/** 测试用:换掉远端适配器(传 null 回到只用本地)。 */
export function useRemoteAdapter(adapter: RemoteAdapter | null | undefined): void {
  remote = adapter;
}

/** 当前生效的适配器名,给健康检查和管理页看。 */
export function storageAdapterName(): 'local' | 's3' {
  return remoteAdapter() ? 's3' : 'local';
}

// ---------------------------------------------------------------------------------------
// 写入挂钩
// ---------------------------------------------------------------------------------------

function newFileId(): string {
  return randomBytes(16).toString('hex');
}

/**
 * 一个值:是 storable data URL 就落盘并回 `/api/files/<id>`,否则原样回来。
 *
 * 白名单之外的 MIME 原样留下(兼容路径:校验器已经认过它,产品的既有行为就是内联),超过
 * `FILE_MAX_BYTES` 的拒绝 —— 上限是部署定的,不是这个模块猜的。
 */
function storeOne(value: unknown, reference: { entity: string; recordId: string; field: string; label: string }, actor: DomainActor): unknown {
  const parsed = parseStorableDataUrl(value);
  if (!parsed) return value;
  if (!allowedMimes().has(parsed.mime)) return value;
  if (parsed.bytes.length > fileMaxBytes()) {
    throw new DomainRepositoryError('BAD_REQUEST', `${reference.label}: file exceeds ${Math.round(fileMaxBytes() / (1024 * 1024))}MB`);
  }
  // 同一条记录、同一个字段、同样的字节:是上一次的那个文件被表单原样送回来了(旧值还是
  // data URL 的记录第一次被编辑就是这样),复用引用行,不再多一行。
  const existing = domainDatabase
    .prepare('SELECT * FROM manus_files WHERE sha256 = ? AND entity = ? AND record_id = ? AND field = ? LIMIT 1')
    .get(parsed.sha256, reference.entity, reference.recordId, reference.field) as FileRow | undefined;
  if (existing) return `/api/files/${existing.id}`;
  localAdapter.put(parsed.sha256, parsed.bytes);
  const id = newFileId();
  domainDatabase
    .prepare('INSERT INTO manus_files (id, sha256, mime, size, name, location, entity, record_id, field, created_by, created_at) VALUES (?,?,?,?,?,?,?,?,?,?,?)')
    .run(id, parsed.sha256, parsed.mime, parsed.bytes.length, parsed.name, 'local', reference.entity, reference.recordId, reference.field, actor.id, Date.now());
  scheduleSpoolFlush();
  return `/api/files/${id}`;
}

/**
 * 仓储在 create / update 的写入点调它:把 `data` 里 image / file 字段的 data URL 换成文件地址。
 * 就地改 `data`;没有可落盘的值时什么都不动。
 */
export function storeUploadValues(entityName: string, data: Record<string, unknown>, actor: DomainActor, recordId: string): void {
  const entity = domainPlan.entities.find(candidate => candidate.name === entityName);
  if (!entity) return;
  for (const field of entity.fields) {
    if (field.sourceType !== 'image' && field.sourceType !== 'file') continue;
    const value = data[field.name];
    if (value === null || value === undefined || value === '') continue;
    const reference = { entity: entityName, recordId, field: field.name, label: field.label || field.name };
    if (Array.isArray(value)) {
      data[field.name] = value.map(item => storeOne(item, reference, actor));
    } else if (typeof value === 'string' && value.startsWith('data:')) {
      data[field.name] = storeOne(value, reference, actor);
    }
  }
}

// ---------------------------------------------------------------------------------------
// spool → S3
// ---------------------------------------------------------------------------------------

let flushing: Promise<{ moved: number; failed: number }> | null = null;
let flushSoon: ReturnType<typeof setTimeout> | null = null;

function scheduleSpoolFlush(): void {
  if (!remoteAdapter() || flushSoon || process.env.VITEST || process.env.NODE_ENV === 'test') return;
  flushSoon = setTimeout(() => {
    flushSoon = null;
    void flushSpool().catch(error => console.warn('[files] spool flush failed', error instanceof Error ? error.message : error));
  }, 250);
  flushSoon.unref?.();
}

/**
 * 把还在本地 spool 里的文件搬到远端。没配远端时什么都不做。
 *
 * 一次搬一份字节(按 sha256),搬成功把所有引用它的行改成 `s3` 并删本地副本。行已经不在
 * (事务回滚了)的字节不搬 —— 它是孤儿,由清理处理。
 */
export function flushSpool(): Promise<{ moved: number; failed: number }> {
  const adapter = remoteAdapter();
  if (!adapter) return Promise.resolve({ moved: 0, failed: 0 });
  if (flushing) return flushing;
  flushing = (async () => {
    let moved = 0, failed = 0;
    const pending = domainDatabase
      .prepare("SELECT sha256, mime FROM manus_files WHERE location = 'local' GROUP BY sha256")
      .all() as Array<{ sha256: string; mime: string }>;
    for (const item of pending) {
      const bytes = localAdapter.get(item.sha256);
      if (!bytes) { failed += 1; continue; }
      try {
        await adapter.put(item.sha256, bytes, item.mime);
        domainDatabase.prepare("UPDATE manus_files SET location = 's3' WHERE sha256 = ? AND location = 'local'").run(item.sha256);
        localAdapter.delete(item.sha256);
        moved += 1;
      } catch (error) {
        failed += 1;
        console.warn('[files] upload to S3 failed', item.sha256, error instanceof Error ? error.message : error);
      }
    }
    return { moved, failed };
  })().finally(() => { flushing = null; });
  return flushing;
}

// ---------------------------------------------------------------------------------------
// 读取
// ---------------------------------------------------------------------------------------

export function fileById(id: string): StoredFile | null {
  const row = domainDatabase.prepare('SELECT * FROM manus_files WHERE id = ?').get(id) as FileRow | undefined;
  return row ? rowToFile(row) : null;
}

/** 文件的字节,先本地后远端。 */
export async function fileBytes(file: StoredFile): Promise<Buffer | null> {
  const local = localAdapter.get(file.sha256);
  if (local) return local;
  const adapter = remoteAdapter();
  return adapter ? adapter.get(file.sha256) : null;
}

const ANONYMOUS_ROLE = '__unauthenticated__';

type RequestLike = { headers: Record<string, string | string[] | undefined> };

/** 请求头里的票据,和 `router.ts` 的 `evalSessionValue` 读同样的三个地方。 */
function ticketOf(req: RequestLike): string | undefined {
  const rawHeader = req.headers['x-manus-test-persona'];
  const explicit = Array.isArray(rawHeader) ? rawHeader[0] : rawHeader;
  if (process.env.NODE_ENV !== 'production' && explicit) return explicit;
  const authorization = req.headers.authorization;
  const bearer = /^Bearer\s+(\S+)$/iu.exec(Array.isArray(authorization) ? authorization[0] : authorization ?? '')?.[1];
  const headerValue = bearer ?? explicit;
  const cookieHeader = req.headers.cookie;
  const cookieText = Array.isArray(cookieHeader) ? cookieHeader.join(';') : String(cookieHeader ?? '');
  const cookie = cookieText.split(';').map(part => part.trim())
    .find(part => part.startsWith('manus_eval_session='))?.slice('manus_eval_session='.length);
  const decoded = () => { try { return decodeURIComponent(cookie as string); } catch { return undefined; } };
  if (process.env.NODE_ENV === 'production' && cookie !== undefined) return decoded();
  if (headerValue) return headerValue;
  return cookie === undefined ? undefined : decoded();
}

/**
 * 一个 Express 请求是谁。默认实现只认服务端签发的票据,没票据时按门的档次给匿名身份;
 * `platformProcedures(kit)` 会把 `router.ts` 的 `actorFor` 装进来,那之后两边判的是同一个人。
 */
let requestActorResolver: (req: RequestLike) => DomainActor = req => {
  const ticket = ticketOf(req);
  const ticketed = ticket ? resolveEvalSession(ticket, { touch: false }) : null;
  if (ticketed) return ticketed;
  if (doorScopeOf(domainPlan) === 'all') return { id: 'anonymous', role: ANONYMOUS_ROLE };
  return { id: 'anonymous', role: domainPlan.authorization.localDemoRole };
};

export function useRequestActorResolver(resolver: (req: RequestLike) => DomainActor): void {
  requestActorResolver = resolver;
}

export function requestActor(req: RequestLike): DomainActor {
  return requestActorResolver(req);
}

/**
 * 这个身份读得到这个文件吗。
 *
 * 引用了记录的文件:按仓储用这个身份读那条记录,读得到、而且那个字段在它读得到的列里、值里
 * 有这个地址 —— 就能读。读不到(不存在、进了回收站、没授权、字段被裁掉)落到第二条:上传者
 * 本人和管理员。没有引用记录的文件只有第二条。
 */
export async function fileReadableBy(file: StoredFile, actor: DomainActor): Promise<boolean> {
  if (file.entity && file.recordId) {
    try {
      const { domainRepository } = await import('./repository');
      const record = domainRepository.get(file.entity, file.recordId, actor) as Record<string, unknown>;
      const value = file.field ? record[file.field] : undefined;
      const url = `/api/files/${file.id}`;
      if (value === url || (Array.isArray(value) && value.includes(url))) return true;
    } catch {
      // 读不到就读不到;下面还有一条路。
    }
  }
  if (actor.role === ANONYMOUS_ROLE || actor.id === 'anonymous') return false;
  if (file.createdBy === actor.id) return true;
  return isAdministrator(actor);
}

const INLINE_MIMES = /^(?:image\/(?!svg)|application\/pdf$)/u;

function contentDisposition(file: StoredFile): string {
  const kind = INLINE_MIMES.test(file.mime) ? 'inline' : 'attachment';
  const ascii = file.name.replace(/[^\x20-\x7e]/gu, '_').replace(/["\\]/gu, '_');
  return `${kind}; filename="${ascii}"; filename*=UTF-8''${encodeURIComponent(file.name)}`;
}

type ExpressLike = {
  get(route: string, handler: (req: RequestLike & { params: Record<string, string> }, res: ResponseLike) => unknown): unknown;
  head?(route: string, handler: (req: RequestLike & { params: Record<string, string> }, res: ResponseLike) => unknown): unknown;
};
type ResponseLike = {
  status(code: number): ResponseLike;
  setHeader(name: string, value: string): unknown;
  end(body?: Buffer | string): unknown;
  json(body: unknown): unknown;
};

/**
 * `GET /api/files/:id`,带鉴权与缓存头。
 *
 * `Cache-Control: private`:内容按 id 不变(immutable),但它是鉴权后才回的,共享缓存不能存。
 */
export function registerFileRoutes(app: ExpressLike): void {
  const handler = async (req: RequestLike & { params: Record<string, string> }, res: ResponseLike, headOnly: boolean) => {
    const id = req.params.id;
    const file = /^[a-f0-9]{32}$/u.test(id ?? '') ? fileById(id) : null;
    if (!file) { res.status(404).json({ error: 'not found' }); return; }
    let actor: DomainActor;
    try { actor = requestActor(req); } catch { actor = { id: 'anonymous', role: ANONYMOUS_ROLE }; }
    if (!(await fileReadableBy(file, actor))) {
      res.status(actor.role === ANONYMOUS_ROLE ? 401 : 403).json({ error: 'forbidden' });
      return;
    }
    const etag = `"${file.sha256}"`;
    res.setHeader('ETag', etag);
    res.setHeader('Cache-Control', 'private, max-age=86400, immutable');
    res.setHeader('X-Content-Type-Options', 'nosniff');
    res.setHeader('Content-Type', file.mime);
    res.setHeader('Content-Disposition', contentDisposition(file));
    if (!INLINE_MIMES.test(file.mime)) res.setHeader('Content-Security-Policy', "sandbox; default-src 'none'");
    const ifNoneMatch = req.headers['if-none-match'];
    if ((Array.isArray(ifNoneMatch) ? ifNoneMatch : [ifNoneMatch]).includes(etag)) { res.status(304).end(); return; }
    const bytes = await fileBytes(file);
    if (!bytes) { res.status(404).json({ error: 'file bytes missing' }); return; }
    res.setHeader('Content-Length', String(bytes.length));
    res.status(200).end(headOnly ? undefined : bytes);
  };
  app.get('/api/files/:id', (req, res) => { void handler(req, res, false).catch(error => { res.status(500).json({ error: error instanceof Error ? error.message : String(error) }); }); });
  app.head?.('/api/files/:id', (req, res) => { void handler(req, res, true).catch(error => { res.status(500).json({ error: error instanceof Error ? error.message : String(error) }); }); });
}

// ---------------------------------------------------------------------------------------
// 用量与清理
// ---------------------------------------------------------------------------------------

export type StorageUsage = {
  adapter: 'local' | 's3';
  files: number;
  /** 去重后的字节数(同样的字节存一份)。 */
  bytes: number;
  /** 引用行的字节和(每个引用算一次)。 */
  referencedBytes: number;
  spoolPending: number;
  byEntity: Array<{ entity: string; files: number; bytes: number }>;
};

export function storageUsage(): StorageUsage {
  const total = domainDatabase.prepare('SELECT COUNT(*) AS files, COALESCE(SUM(size), 0) AS bytes FROM manus_files').get() as { files: number; bytes: number };
  const unique = domainDatabase.prepare('SELECT COALESCE(SUM(size), 0) AS bytes FROM (SELECT sha256, MAX(size) AS size FROM manus_files GROUP BY sha256)').get() as { bytes: number };
  const spool = domainDatabase.prepare("SELECT COUNT(DISTINCT sha256) AS pending FROM manus_files WHERE location = 'local'").get() as { pending: number };
  const byEntity = domainDatabase
    .prepare("SELECT COALESCE(entity, '') AS entity, COUNT(*) AS files, COALESCE(SUM(size), 0) AS bytes FROM manus_files GROUP BY entity ORDER BY bytes DESC")
    .all() as Array<{ entity: string; files: number; bytes: number }>;
  const adapter = storageAdapterName();
  return {
    adapter,
    files: Number(total.files),
    bytes: Number(unique.bytes),
    referencedBytes: Number(total.bytes),
    spoolPending: adapter === 's3' ? Number(spool.pending) : 0,
    byEntity: byEntity.map(row => ({ entity: row.entity, files: Number(row.files), bytes: Number(row.bytes) })),
  };
}

/** 一份字节还有没有别的引用行;没有就把它从存储里删掉。 */
async function deleteBytesIfUnreferenced(sha256: string): Promise<boolean> {
  const still = domainDatabase.prepare('SELECT 1 FROM manus_files WHERE sha256 = ? LIMIT 1').get(sha256);
  if (still) return false;
  localAdapter.delete(sha256);
  const adapter = remoteAdapter();
  if (adapter) await adapter.delete(sha256);
  return true;
}

/**
 * 删掉不再被任何记录引用的文件。
 *
 * 「引用」看两张表:活着的 `manus_records` 和回收站 `manus_trash`(回收站里的记录被恢复时
 * 附件还得在)。判据是**记录里的值**,不只是引用行的 (entity, record_id):一条记录换了照片,
 * 旧文件的引用行还指着它,但记录的值已经不是那个地址了。
 *
 * 只删比 `olderThanMs` 更早创建的:一个刚写进去、事务还没提交的引用行不该被清理撞上。
 * 顺带扫本地目录里没有任何引用行的字节(事务回滚留下的),按修改时间用同一个阈值。
 */
export async function deleteOrphanFiles(olderThanMs: number, now = Date.now()): Promise<{ rows: number; blobs: number }> {
  const cutoff = now - Math.max(0, olderThanMs);
  const rows = domainDatabase
    .prepare('SELECT * FROM manus_files WHERE created_at <= ? ORDER BY created_at')
    .all(cutoff) as FileRow[];
  const live = domainDatabase.prepare('SELECT data FROM manus_records WHERE entity = ? AND id = ?');
  const trashed = domainDatabase.prepare('SELECT snapshot FROM manus_trash WHERE entity = ? AND id = ?');
  let deletedRows = 0, deletedBlobs = 0;
  const candidates = new Set<string>();
  for (const row of rows) {
    let referenced = false;
    if (row.entity && row.record_id) {
      const url = `/api/files/${row.id}`;
      for (const statement of [live, trashed]) {
        const found = statement.get(row.entity, row.record_id) as { data?: string; snapshot?: string } | undefined;
        const text = found?.data ?? found?.snapshot;
        if (text && text.includes(url)) { referenced = true; break; }
      }
    }
    if (referenced) continue;
    domainDatabase.prepare('DELETE FROM manus_files WHERE id = ?').run(row.id);
    deletedRows += 1;
    candidates.add(row.sha256);
  }
  for (const sha256 of candidates) {
    if (await deleteBytesIfUnreferenced(sha256)) deletedBlobs += 1;
  }
  // 目录里没有引用行的字节。
  const root = filesRoot();
  if (existsSync(root)) {
    const known = domainDatabase.prepare('SELECT 1 FROM manus_files WHERE sha256 = ? LIMIT 1');
    for (const name of readdirSync(root)) {
      if (!/^[a-f0-9]{64}$/u.test(name)) {
        // 被打断的临时文件,过了阈值也清。
        if (name.endsWith('.tmp')) {
          try { if (statSync(path.join(root, name)).mtimeMs <= cutoff) rmSync(path.join(root, name), { force: true }); } catch { /* 已经不在了 */ }
        }
        continue;
      }
      if (known.get(name)) continue;
      try {
        if (statSync(path.join(root, name)).mtimeMs <= cutoff) { rmSync(path.join(root, name), { force: true }); deletedBlobs += 1; }
      } catch { /* 已经不在了 */ }
    }
  }
  return { rows: deletedRows, blobs: deletedBlobs };
}
