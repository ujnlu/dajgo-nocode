// 产品级的 API key —— 管理员签发,每把 key 绑一个契约角色,REST 接口(`rest-api.ts`)拿它当身份。
//
// 三条边界:
// - **明文只出现一次。** 库里存的是 SHA-256;创建那一刻把明文回给管理员,之后只剩前缀
//   (`mk_ab12cd…`)给人认。丢了就重新签一把,没有「找回」。
// - **key 就是它绑的角色,不多不少。** 一把 key 的读写范围由契约里那个角色的授权决定,
//   审批、状态门、字段级收窄、审计全部原样继承 —— REST 不是第二套授权。
// - **每把 key 自己限流。** 令牌桶,默认 600 次/分钟,签发时可按 key 改;桶在进程内存里,
//   重启清零,这对「防一把 key 打满服务」这个目的够用。
import { createHash, randomBytes } from 'node:crypto';
import { domainDatabase } from './database';
import { roleOptions } from './administration';

export const API_KEY_PREFIX = 'mk_';
export const DEFAULT_RATE_LIMIT_PER_MINUTE = 600;
/** 展示用前缀的长度(含 `mk_`):够人认出是哪一把,不够拼回明文。 */
const DISPLAY_PREFIX_LENGTH = 10;
/** `last_used_at` 至少隔这么久才写一次,一把每秒打十次的 key 不该每次都写库。 */
const TOUCH_INTERVAL_MS = 10_000;

domainDatabase.exec(`
  CREATE TABLE IF NOT EXISTS manus_api_keys (
    id TEXT PRIMARY KEY,
    name TEXT NOT NULL,
    key_hash TEXT NOT NULL UNIQUE,
    prefix TEXT NOT NULL,
    role TEXT NOT NULL,
    expires_at INTEGER,
    enabled INTEGER NOT NULL DEFAULT 1,
    rate_limit INTEGER NOT NULL DEFAULT ${DEFAULT_RATE_LIMIT_PER_MINUTE},
    last_used_at INTEGER,
    created_by TEXT NOT NULL,
    created_at INTEGER NOT NULL
  );
`);

type Row = {
  id: string; name: string; key_hash: string; prefix: string; role: string; expires_at: number | null;
  enabled: number; rate_limit: number; last_used_at: number | null; created_by: string; created_at: number;
};

export type ApiKeyView = {
  id: string;
  name: string;
  /** 明文的前几位,给列表认 key 用。 */
  prefix: string;
  role: string;
  expiresAt: number | null;
  enabled: boolean;
  /** 每分钟允许的请求数。 */
  rateLimit: number;
  lastUsedAt: number | null;
  createdBy: string;
  createdAt: number;
};

export type ApiKeyResolution =
  | { ok: true; key: ApiKeyView }
  | { ok: false; reason: 'invalid' | 'disabled' | 'expired' };

function toView(row: Row): ApiKeyView {
  return {
    id: row.id, name: row.name, prefix: row.prefix, role: row.role,
    expiresAt: row.expires_at ?? null, enabled: row.enabled === 1, rateLimit: row.rate_limit,
    lastUsedAt: row.last_used_at ?? null, createdBy: row.created_by, createdAt: row.created_at,
  };
}

export function hashApiKey(secret: string): string {
  return createHash('sha256').update(secret, 'utf8').digest('hex');
}

function rowById(id: string): Row | undefined {
  return domainDatabase.prepare('SELECT * FROM manus_api_keys WHERE id = ?').get(id) as Row | undefined;
}

export function listApiKeys(): ApiKeyView[] {
  return (domainDatabase.prepare('SELECT * FROM manus_api_keys ORDER BY created_at DESC').all() as Row[]).map(toView);
}

function assertRole(role: string): void {
  if (!roleOptions().some(option => option.id === role)) throw new Error(`Unknown role: ${role}`);
}

function normaliseRateLimit(value: number | undefined): number {
  if (value === undefined) return DEFAULT_RATE_LIMIT_PER_MINUTE;
  if (!Number.isFinite(value) || value < 1) throw new Error('The rate limit must be at least 1 request per minute');
  return Math.min(100_000, Math.floor(value));
}

/** 签发。返回值里的 `secret` 是这把 key 唯一一次以明文出现。 */
export function createApiKey(input: {
  name: string; role: string; expiresAt?: number | null; rateLimit?: number; createdBy: string;
}): { key: ApiKeyView; secret: string } {
  const name = input.name.trim();
  if (!name) throw new Error('An API key needs a name');
  assertRole(input.role);
  const secret = API_KEY_PREFIX + randomBytes(24).toString('base64url');
  const id = randomBytes(8).toString('hex');
  const now = Date.now();
  const expiresAt = input.expiresAt ?? null;
  if (expiresAt !== null && (!Number.isFinite(expiresAt) || expiresAt <= now)) throw new Error('The expiry must be in the future');
  domainDatabase.prepare(`
    INSERT INTO manus_api_keys (id, name, key_hash, prefix, role, expires_at, enabled, rate_limit, last_used_at, created_by, created_at)
    VALUES (?, ?, ?, ?, ?, ?, 1, ?, NULL, ?, ?)
  `).run(id, name, hashApiKey(secret), secret.slice(0, DISPLAY_PREFIX_LENGTH), input.role, expiresAt, normaliseRateLimit(input.rateLimit), input.createdBy, now);
  return { key: toView(rowById(id)!), secret };
}

export function updateApiKey(id: string, patch: {
  name?: string; role?: string; enabled?: boolean; expiresAt?: number | null; rateLimit?: number;
}): ApiKeyView {
  const existing = rowById(id);
  if (!existing) throw new Error('No such API key');
  if (patch.role !== undefined) assertRole(patch.role);
  const name = patch.name === undefined ? existing.name : patch.name.trim();
  if (!name) throw new Error('An API key needs a name');
  const rateLimit = patch.rateLimit === undefined ? existing.rate_limit : normaliseRateLimit(patch.rateLimit);
  domainDatabase.prepare(`
    UPDATE manus_api_keys SET name = ?, role = ?, enabled = ?, expires_at = ?, rate_limit = ? WHERE id = ?
  `).run(name, patch.role ?? existing.role, patch.enabled === undefined ? existing.enabled : (patch.enabled ? 1 : 0),
    patch.expiresAt === undefined ? existing.expires_at : patch.expiresAt, rateLimit, id);
  if (patch.rateLimit !== undefined) buckets.delete(id);
  return toView(rowById(id)!);
}

export function deleteApiKey(id: string): void {
  domainDatabase.prepare('DELETE FROM manus_api_keys WHERE id = ?').run(id);
  buckets.delete(id);
}

/** 拿明文换记录。三种拒绝分开报,调用方决定要不要把区别说给外面听。 */
export function resolveApiKey(secret: string, now = Date.now()): ApiKeyResolution {
  const trimmed = secret.trim();
  if (!trimmed.startsWith(API_KEY_PREFIX)) return { ok: false, reason: 'invalid' };
  const row = domainDatabase.prepare('SELECT * FROM manus_api_keys WHERE key_hash = ?').get(hashApiKey(trimmed)) as Row | undefined;
  if (!row) return { ok: false, reason: 'invalid' };
  if (row.enabled !== 1) return { ok: false, reason: 'disabled' };
  if (row.expires_at !== null && row.expires_at <= now) return { ok: false, reason: 'expired' };
  if (row.last_used_at === null || now - row.last_used_at >= TOUCH_INTERVAL_MS) {
    domainDatabase.prepare('UPDATE manus_api_keys SET last_used_at = ? WHERE id = ?').run(now, row.id);
    row.last_used_at = now;
  }
  return { ok: true, key: toView(row) };
}

// 令牌桶:容量 = 每分钟额度,按毫秒匀速回填。一把 key 一个桶,只在内存里。
const buckets = new Map<string, { tokens: number; at: number }>();

export type RateDecision = { allowed: boolean; remaining: number; limit: number; retryAfterMs: number };

export function consumeRateToken(key: Pick<ApiKeyView, 'id' | 'rateLimit'>, now = Date.now()): RateDecision {
  const limit = Math.max(1, key.rateLimit);
  const perMs = limit / 60_000;
  const bucket = buckets.get(key.id) ?? { tokens: limit, at: now };
  const refilled = Math.min(limit, bucket.tokens + Math.max(0, now - bucket.at) * perMs);
  if (refilled < 1) {
    buckets.set(key.id, { tokens: refilled, at: now });
    return { allowed: false, remaining: 0, limit, retryAfterMs: Math.ceil((1 - refilled) / perMs) };
  }
  buckets.set(key.id, { tokens: refilled - 1, at: now });
  return { allowed: true, remaining: Math.floor(refilled - 1), limit, retryAfterMs: 0 };
}

/** 测试用:清空所有桶。 */
export function resetApiKeyRateLimitsForTests(): void {
  buckets.clear();
}
