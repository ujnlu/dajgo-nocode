// 数据助手的模型凭证 —— 每个账号一份,密文落库,明文只在服务端解出来用一次。
//
// 为什么在服务端而不是浏览器:key 要跨设备、跨会话可用,而 localStorage 换台机器就没了。
// 为什么按账号而不是按产品:一个 key 是一个人的账单,管理员配的 key 不该被每个编辑者花掉。
// 为什么加密而不是哈希:调用模型要把它原样发出去,哈希不可逆。密钥材料优先取 `JWT_SECRET`
// (部署方本来就要生成它),没有配时生成一份随机材料落在 `manus_assistant_secret` 里,这样
// 开发态没有 `.env` 也能跨重启读回来;换了材料旧密文就解不开,`readAssistantSettings` 对这种
// 行返回 null 而不是抛,界面读作「需要重新填写」。
//
// 客户端永远只拿到 `keyHint`(末四位),读回接口不存在返回明文的形状。
import { createCipheriv, createDecipheriv, randomBytes, scryptSync } from 'node:crypto';
import { domainDatabase } from './database';

export type AssistantProtocol = 'openai' | 'anthropic';

export type AssistantSettings = {
  /** 预设 id:`openai` / `anthropic` / `deepseek` / `custom` / `custom-anthropic`。 */
  provider: string;
  protocol: AssistantProtocol;
  baseUrl: string;
  model: string;
  apiKey: string;
};

export type StoredAssistantSettings = Omit<AssistantSettings, 'apiKey'> & {
  keyHint: string;
  updatedAt: number;
  /** `builtin` 时 key 来自部署环境变量,不是这个账号自己存的。 */
  source: 'account' | 'builtin';
};

const CIPHER_VERSION = 'v1';
const SALT = 'manus-assistant-settings-v1';

domainDatabase.exec(`
  CREATE TABLE IF NOT EXISTS manus_assistant_settings (
    account_key TEXT PRIMARY KEY,
    provider TEXT NOT NULL,
    protocol TEXT NOT NULL,
    base_url TEXT NOT NULL,
    model TEXT NOT NULL,
    key_ciphertext TEXT NOT NULL,
    key_hint TEXT NOT NULL,
    updated_at INTEGER NOT NULL
  );
  CREATE TABLE IF NOT EXISTS manus_assistant_secret (
    id INTEGER PRIMARY KEY CHECK (id = 1),
    secret TEXT NOT NULL
  );
`);

let cachedKey: Buffer | null = null;

function secretMaterial(): string {
  const configured = process.env.JWT_SECRET ?? '';
  if (configured.trim().length > 0) return configured;
  const stored = domainDatabase.prepare('SELECT secret FROM manus_assistant_secret WHERE id = 1').get() as
    | { secret: string } | undefined;
  if (stored?.secret) return stored.secret;
  const generated = randomBytes(32).toString('base64url');
  domainDatabase.prepare('INSERT INTO manus_assistant_secret (id, secret) VALUES (1, ?)').run(generated);
  return generated;
}

function encryptionKey(): Buffer {
  if (!cachedKey) cachedKey = scryptSync(secretMaterial(), SALT, 32);
  return cachedKey;
}

/** 测试用:换了 `JWT_SECRET` 之后让下一次读写重新派生密钥。 */
export function resetAssistantSecretCache(): void {
  cachedKey = null;
}

export function encryptSecret(plain: string): string {
  const iv = randomBytes(12);
  const cipher = createCipheriv('aes-256-gcm', encryptionKey(), iv);
  const body = Buffer.concat([cipher.update(plain, 'utf8'), cipher.final()]);
  const tag = cipher.getAuthTag();
  return [CIPHER_VERSION, iv.toString('base64url'), tag.toString('base64url'), body.toString('base64url')].join('.');
}

export function decryptSecret(stored: string): string | null {
  const [version, iv, tag, body] = stored.split('.');
  if (version !== CIPHER_VERSION || !iv || !tag || !body) return null;
  try {
    const decipher = createDecipheriv('aes-256-gcm', encryptionKey(), Buffer.from(iv, 'base64url'));
    decipher.setAuthTag(Buffer.from(tag, 'base64url'));
    return Buffer.concat([decipher.update(Buffer.from(body, 'base64url')), decipher.final()]).toString('utf8');
  } catch {
    return null;
  }
}

export function keyHintOf(apiKey: string): string {
  const trimmed = apiKey.trim();
  if (trimmed.length <= 4) return '••••';
  return `••••${trimmed.slice(-4)}`;
}

export type AssistantProfile = Omit<AssistantSettings, 'apiKey'> & {
  id: string;
  name: string;
  keyHint: string;
  updatedAt: number;
  /** 密文解不开了(密钥材料换过):要重填 key。 */
  stale?: boolean;
};

// 一个账号可以存多套模型配置(一个 DeepSeek 做日常、一个带视觉的看图),其中一套是「使用中」。
// 旧表 `manus_assistant_settings` 一账号一行:第一次读到时迁成一条配置,并设为使用中。
domainDatabase.exec(`
  CREATE TABLE IF NOT EXISTS manus_assistant_profiles (
    id TEXT PRIMARY KEY,
    account_key TEXT NOT NULL,
    name TEXT NOT NULL,
    provider TEXT NOT NULL,
    protocol TEXT NOT NULL,
    base_url TEXT NOT NULL,
    model TEXT NOT NULL,
    key_ciphertext TEXT NOT NULL,
    key_hint TEXT NOT NULL,
    updated_at INTEGER NOT NULL
  );
  CREATE INDEX IF NOT EXISTS manus_assistant_profiles_account ON manus_assistant_profiles(account_key, updated_at DESC);
  CREATE TABLE IF NOT EXISTS manus_assistant_active (
    account_key TEXT PRIMARY KEY,
    profile_id TEXT NOT NULL
  );
`);

type ProfileRow = {
  id: string; account_key: string; name: string; provider: string; protocol: string; base_url: string; model: string;
  key_ciphertext: string; key_hint: string; updated_at: number;
};

function normalizeBaseUrl(value: string): string {
  return value.trim().replace(/\/+$/u, '');
}

function migrateLegacy(accountKey: string): void {
  const legacy = domainDatabase.prepare('SELECT * FROM manus_assistant_settings WHERE account_key = ?').get(accountKey) as
    | { provider: string; protocol: string; base_url: string; model: string; key_ciphertext: string; key_hint: string; updated_at: number } | undefined;
  if (!legacy) return;
  const id = randomBytes(8).toString('hex');
  domainDatabase.prepare(`INSERT INTO manus_assistant_profiles (id, account_key, name, provider, protocol, base_url, model, key_ciphertext, key_hint, updated_at)
    VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?)`).run(id, accountKey, legacy.model || legacy.provider, legacy.provider, legacy.protocol, legacy.base_url, legacy.model,
    legacy.key_ciphertext, legacy.key_hint, legacy.updated_at);
  domainDatabase.prepare('INSERT OR REPLACE INTO manus_assistant_active (account_key, profile_id) VALUES (?, ?)').run(accountKey, id);
  domainDatabase.prepare('DELETE FROM manus_assistant_settings WHERE account_key = ?').run(accountKey);
}

function profileRows(accountKey: string): ProfileRow[] {
  migrateLegacy(accountKey);
  return domainDatabase.prepare('SELECT * FROM manus_assistant_profiles WHERE account_key = ? ORDER BY updated_at DESC').all(accountKey) as ProfileRow[];
}

function toProfile(row: ProfileRow): AssistantProfile {
  return {
    id: row.id, name: row.name, provider: row.provider, protocol: row.protocol as AssistantProtocol, baseUrl: row.base_url, model: row.model,
    keyHint: row.key_hint, updatedAt: row.updated_at,
    ...(decryptSecret(row.key_ciphertext) === null ? { stale: true } : {}),
  };
}

export function listAssistantProfiles(accountKey: string): AssistantProfile[] {
  return profileRows(accountKey).map(toProfile);
}

export function activeAssistantProfileId(accountKey: string): string | null {
  const rows = profileRows(accountKey);
  const active = domainDatabase.prepare('SELECT profile_id FROM manus_assistant_active WHERE account_key = ?').get(accountKey) as { profile_id: string } | undefined;
  if (active && rows.some(row => row.id === active.profile_id)) return active.profile_id;
  // 使用中的那条被删了、或者从没选过:最近保存的那条顶上。
  const fallback = rows[0]?.id ?? null;
  if (fallback) domainDatabase.prepare('INSERT OR REPLACE INTO manus_assistant_active (account_key, profile_id) VALUES (?, ?)').run(accountKey, fallback);
  else domainDatabase.prepare('DELETE FROM manus_assistant_active WHERE account_key = ?').run(accountKey);
  return fallback;
}

export function selectAssistantProfile(accountKey: string, id: string): AssistantProfile {
  const row = profileRows(accountKey).find(item => item.id === id);
  if (!row) throw new Error('No such model configuration');
  domainDatabase.prepare('INSERT OR REPLACE INTO manus_assistant_active (account_key, profile_id) VALUES (?, ?)').run(accountKey, id);
  return toProfile(row);
}

export function saveAssistantProfile(
  accountKey: string,
  input: Omit<AssistantSettings, 'apiKey'> & { id?: string; name?: string; apiKey?: string },
): AssistantProfile {
  const existing = input.id ? profileRows(accountKey).find(row => row.id === input.id) : undefined;
  if (input.id && !existing) throw new Error('No such model configuration');
  const apiKey = input.apiKey?.trim() ?? '';
  // 改模型、改地址不必重抄一遍 key:空 key 沿用已存的那份;新建时没有 key 就拒绝。
  const ciphertext = apiKey ? encryptSecret(apiKey) : existing?.key_ciphertext;
  if (!ciphertext) throw new Error('An API key is required');
  const hint = apiKey ? keyHintOf(apiKey) : existing?.key_hint ?? '••••';
  const id = existing?.id ?? randomBytes(8).toString('hex');
  const model = input.model.trim();
  const name = (input.name ?? '').trim() || existing?.name || model || input.provider;
  const updatedAt = Date.now();
  domainDatabase.prepare(`
    INSERT INTO manus_assistant_profiles (id, account_key, name, provider, protocol, base_url, model, key_ciphertext, key_hint, updated_at)
    VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?)
    ON CONFLICT(id) DO UPDATE SET name = excluded.name, provider = excluded.provider, protocol = excluded.protocol,
      base_url = excluded.base_url, model = excluded.model, key_ciphertext = excluded.key_ciphertext,
      key_hint = excluded.key_hint, updated_at = excluded.updated_at
  `).run(id, accountKey, name, input.provider, input.protocol, normalizeBaseUrl(input.baseUrl), model, ciphertext, hint, updatedAt);
  // 新加的那套直接用起来;改已有的不动「使用中」。
  if (!existing) domainDatabase.prepare('INSERT OR REPLACE INTO manus_assistant_active (account_key, profile_id) VALUES (?, ?)').run(accountKey, id);
  return { id, name, provider: input.provider, protocol: input.protocol, baseUrl: normalizeBaseUrl(input.baseUrl), model, keyHint: hint, updatedAt };
}

export function deleteAssistantProfile(accountKey: string, id: string): void {
  domainDatabase.prepare('DELETE FROM manus_assistant_profiles WHERE account_key = ? AND id = ?').run(accountKey, id);
  activeAssistantProfileId(accountKey);
}

/** 兼容旧调用:一账号一套的写法,等价于「新建或覆盖使用中的那套」。 */
export function saveAssistantSettings(
  accountKey: string,
  settings: Omit<AssistantSettings, 'apiKey'> & { apiKey?: string },
): StoredAssistantSettings {
  const active = activeAssistantProfileId(accountKey);
  const profile = saveAssistantProfile(accountKey, { ...settings, ...(active ? { id: active } : {}) });
  return { provider: profile.provider, protocol: profile.protocol, baseUrl: profile.baseUrl, model: profile.model, keyHint: profile.keyHint, updatedAt: profile.updatedAt, source: 'account' };
}

export function clearAssistantSettings(accountKey: string): void {
  for (const row of profileRows(accountKey)) deleteAssistantProfile(accountKey, row.id);
}

/** 部署环境变量里的内置模型网关 —— 和 `_core/llm.ts` 读的是同两个变量。 */
export function builtInAssistantSettings(): AssistantSettings | null {
  const apiKey = process.env.BUILT_IN_FORGE_API_KEY ?? '';
  if (!apiKey.trim()) return null;
  const baseUrl = normalizeBaseUrl(process.env.BUILT_IN_FORGE_API_URL ?? '') || 'https://forge.manus.im';
  return { provider: 'builtin', protocol: 'openai', baseUrl, model: process.env.BUILT_IN_ASSISTANT_MODEL ?? '', apiKey };
}

/** 服务端用:这个账号此刻该拿哪套凭证去调模型。使用中的那套优先,其次是部署内置的。 */
export function readAssistantSettings(accountKey: string, profileId?: string): AssistantSettings | null {
  const id = profileId ?? activeAssistantProfileId(accountKey);
  const row = id ? profileRows(accountKey).find(item => item.id === id) : undefined;
  if (row) {
    const apiKey = decryptSecret(row.key_ciphertext);
    if (apiKey !== null) {
      return { provider: row.provider, protocol: row.protocol as AssistantProtocol, baseUrl: row.base_url, model: row.model, apiKey };
    }
  }
  return builtInAssistantSettings();
}

/** 客户端用:使用中的那套,不带明文。`stale` 表示密文解不开了(密钥材料换过),要重填。 */
export function describeAssistantSettings(accountKey: string): (StoredAssistantSettings & { stale?: boolean }) | null {
  const id = activeAssistantProfileId(accountKey);
  const row = id ? profileRows(accountKey).find(item => item.id === id) : undefined;
  if (row) {
    const profile = toProfile(row);
    return { provider: profile.provider, protocol: profile.protocol, baseUrl: profile.baseUrl, model: profile.model, keyHint: profile.keyHint, updatedAt: profile.updatedAt, source: 'account', ...(profile.stale ? { stale: true } : {}) };
  }
  const builtIn = builtInAssistantSettings();
  if (!builtIn) return null;
  return {
    provider: builtIn.provider, protocol: builtIn.protocol, baseUrl: builtIn.baseUrl, model: builtIn.model,
    keyHint: keyHintOf(builtIn.apiKey), updatedAt: 0, source: 'builtin',
  };
}
