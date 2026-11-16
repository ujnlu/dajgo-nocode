// TOTP 二次验证(RFC 6238),不引依赖。
//
// 一个人自己在「安全」里启用:服务端生成 secret,给 otpauth:// 链接和手工密钥(二维码不画,任何
// 验证器应用都能手输);人用验证器算出的第一枚码确认,启用生效,同时发 8 个一次性恢复码。启用后
// 登录多一步:口令验完不发票,先发一枚**挑战令牌**(`totpChallengeFor`),验证码或恢复码对了才
// 发票(`completeTotpChallenge`)。管理员可以为某个账号解除(丢了手机的人)。
//
// secret 用 `assistant-settings.ts` 的密钥材料加密存;恢复码只存哈希,每个只能用一次。
// 挑战令牌在进程内存里,5 分钟过期,错 5 次作废 —— 和票据一样,重启即失效。
import { createHmac, randomBytes, timingSafeEqual, createHash } from 'node:crypto';
import { domainDatabase } from './database';
import { decryptSecret, encryptSecret } from './assistant-settings';

domainDatabase.exec(`
  CREATE TABLE IF NOT EXISTS manus_totp (
    identifier TEXT PRIMARY KEY,
    secret_ciphertext TEXT NOT NULL,
    enabled INTEGER NOT NULL DEFAULT 0,
    recovery_hashes TEXT NOT NULL DEFAULT '[]',
    last_step INTEGER NOT NULL DEFAULT 0,
    created_at INTEGER NOT NULL,
    confirmed_at INTEGER
  );
`);

const STEP_SECONDS = 30;
const DIGITS = 6;
const WINDOW = 1;
const RECOVERY_COUNT = 8;
const CHALLENGE_TTL_MS = 5 * 60 * 1000;
const CHALLENGE_MAX_ATTEMPTS = 5;
const ALPHABET = 'ABCDEFGHIJKLMNOPQRSTUVWXYZ234567';

export function base32Encode(bytes: Buffer): string {
  let bits = 0; let value = 0; let output = '';
  for (const byte of bytes) {
    value = (value << 8) | byte; bits += 8;
    while (bits >= 5) { output += ALPHABET[(value >>> (bits - 5)) & 31]; bits -= 5; }
  }
  if (bits > 0) output += ALPHABET[(value << (5 - bits)) & 31];
  return output;
}

export function base32Decode(text: string): Buffer {
  const clean = text.toUpperCase().replace(/[^A-Z2-7]/gu, '');
  let bits = 0; let value = 0; const out: number[] = [];
  for (const char of clean) {
    value = (value << 5) | ALPHABET.indexOf(char); bits += 5;
    if (bits >= 8) { out.push((value >>> (bits - 8)) & 255); bits -= 8; }
  }
  return Buffer.from(out);
}

function hotp(secret: Buffer, counter: number): string {
  const message = Buffer.alloc(8);
  message.writeUInt32BE(Math.floor(counter / 0x100000000), 0);
  message.writeUInt32BE(counter >>> 0, 4);
  const digest = createHmac('sha1', secret).update(message).digest();
  const offset = digest[digest.length - 1] & 0x0f;
  const binary = ((digest[offset] & 0x7f) << 24) | (digest[offset + 1] << 16) | (digest[offset + 2] << 8) | digest[offset + 3];
  return String(binary % 10 ** DIGITS).padStart(DIGITS, '0');
}

/** 某个时刻的验证码;测试用它算「验证器会显示什么」。 */
export function totpCode(secretBase32: string, at = Date.now()): string {
  return hotp(base32Decode(secretBase32), Math.floor(at / 1000 / STEP_SECONDS));
}

/** 前后各一步的容差;返回命中的时间步(用来防重放),不命中返回 null。 */
export function totpMatchStep(secretBase32: string, code: string, at = Date.now()): number | null {
  const digits = String(code ?? '').replace(/\s+/gu, '');
  if (!/^\d{6}$/u.test(digits)) return null;
  const secret = base32Decode(secretBase32);
  const step = Math.floor(at / 1000 / STEP_SECONDS);
  for (let delta = -WINDOW; delta <= WINDOW; delta += 1) {
    const expected = Buffer.from(hotp(secret, step + delta));
    if (expected.length === digits.length && timingSafeEqual(expected, Buffer.from(digits))) return step + delta;
  }
  return null;
}

export function otpauthUrl(issuer: string, account: string, secretBase32: string): string {
  const label = `${encodeURIComponent(issuer)}:${encodeURIComponent(account)}`;
  return `otpauth://totp/${label}?secret=${secretBase32}&issuer=${encodeURIComponent(issuer)}&algorithm=SHA1&digits=${DIGITS}&period=${STEP_SECONDS}`;
}

type Row = { identifier: string; secret_ciphertext: string; enabled: number; recovery_hashes: string; last_step: number; created_at: number; confirmed_at: number | null };

function key(identifier: string): string { return identifier.trim().toLocaleLowerCase('en'); }
function rowOf(identifier: string): Row | undefined {
  return domainDatabase.prepare('SELECT * FROM manus_totp WHERE identifier = ?').get(key(identifier)) as Row | undefined;
}
function secretOf(row: Row): string | null { return decryptSecret(row.secret_ciphertext); }
function hashRecovery(code: string): string {
  return createHash('sha256').update(code.toUpperCase().replace(/[^A-Z0-9]/gu, '')).digest('base64url');
}
function parseHashes(raw: string): string[] {
  try { const parsed = JSON.parse(raw) as unknown; return Array.isArray(parsed) ? parsed.filter((item): item is string => typeof item === 'string') : []; }
  catch { return []; }
}

export type TotpStatus = { enabled: boolean; pending: boolean; recoveryRemaining: number; confirmedAt: number | null };

export function totpStatus(identifier: string): TotpStatus {
  const row = rowOf(identifier);
  if (!row) return { enabled: false, pending: false, recoveryRemaining: 0, confirmedAt: null };
  return { enabled: row.enabled === 1, pending: row.enabled !== 1, recoveryRemaining: parseHashes(row.recovery_hashes).length, confirmedAt: row.confirmed_at };
}

export function totpEnabled(identifier: string): boolean {
  return rowOf(identifier)?.enabled === 1;
}

/** 第一步:生成(或重新生成)secret,未确认前不生效。已启用的账号要先解除。 */
export function beginTotpEnrollment(identifier: string, issuer: string): { secret: string; otpauth: string } {
  const existing = rowOf(identifier);
  if (existing?.enabled === 1) throw new Error('Two-factor authentication is already enabled');
  const secret = base32Encode(randomBytes(20));
  domainDatabase.prepare(`INSERT INTO manus_totp (identifier, secret_ciphertext, enabled, recovery_hashes, last_step, created_at, confirmed_at)
    VALUES (?, ?, 0, '[]', 0, ?, NULL)
    ON CONFLICT(identifier) DO UPDATE SET secret_ciphertext = excluded.secret_ciphertext, enabled = 0, recovery_hashes = '[]', last_step = 0, created_at = excluded.created_at, confirmed_at = NULL`)
    .run(key(identifier), encryptSecret(secret), Date.now());
  return { secret, otpauth: otpauthUrl(issuer, key(identifier), secret) };
}

function newRecoveryCodes(): string[] {
  return Array.from({ length: RECOVERY_COUNT }, () => {
    const raw = randomBytes(5).toString('hex').toUpperCase();
    return `${raw.slice(0, 5)}-${raw.slice(5)}`;
  });
}

/** 第二步:验证器显示的第一枚码对了才启用;恢复码只在这个返回值里出现一次。 */
export function confirmTotpEnrollment(identifier: string, code: string, at = Date.now()): { recoveryCodes: string[] } {
  const row = rowOf(identifier);
  if (!row || row.enabled === 1) throw new Error('No pending two-factor enrollment');
  const secret = secretOf(row);
  const step = secret ? totpMatchStep(secret, code, at) : null;
  if (step === null) throw new Error('The verification code does not match');
  const recoveryCodes = newRecoveryCodes();
  domainDatabase.prepare('UPDATE manus_totp SET enabled = 1, recovery_hashes = ?, last_step = ?, confirmed_at = ? WHERE identifier = ?')
    .run(JSON.stringify(recoveryCodes.map(hashRecovery)), step, at, key(identifier));
  return { recoveryCodes };
}

/** 解除:本人(验完一枚码)或管理员(不需要码)。 */
export function disableTotp(identifier: string): void {
  domainDatabase.prepare('DELETE FROM manus_totp WHERE identifier = ?').run(key(identifier));
}

/**
 * 登录第二步的比对:先当验证码,再当恢复码。验证码不能重放(同一时间步只认一次);
 * 恢复码用掉就删。返回用的是哪一种,不匹配返回 null。
 */
export function verifyTotpOrRecovery(identifier: string, code: string, at = Date.now()): 'totp' | 'recovery' | null {
  const row = rowOf(identifier);
  if (!row || row.enabled !== 1) return null;
  const secret = secretOf(row);
  const step = secret ? totpMatchStep(secret, code, at) : null;
  if (step !== null) {
    if (step <= row.last_step) return null;
    domainDatabase.prepare('UPDATE manus_totp SET last_step = ? WHERE identifier = ?').run(step, key(identifier));
    return 'totp';
  }
  const hashes = parseHashes(row.recovery_hashes);
  const wanted = hashRecovery(String(code ?? ''));
  const index = hashes.findIndex(hash => hash.length === wanted.length && timingSafeEqual(Buffer.from(hash), Buffer.from(wanted)));
  if (index < 0) return null;
  hashes.splice(index, 1);
  domainDatabase.prepare('UPDATE manus_totp SET recovery_hashes = ? WHERE identifier = ?').run(JSON.stringify(hashes), key(identifier));
  return 'recovery';
}

// ── 登录第二步的挑战 ────────────────────────────────────────────────────────────────

type Challenge = { identifier: string; role: string; mint: () => string; expiresAt: number; attempts: number };
const challenges = new Map<string, Challenge>();

function sweepChallenges(now: number): void {
  for (const [token, challenge] of challenges) if (challenge.expiresAt <= now) challenges.delete(token);
}

/**
 * 口令验完之后问这一句。这个标识启用了 TOTP 就登记一枚挑战并返回令牌,票**不发**;没启用返回 null,
 * 调用方照旧发票。`mint` 是「发票」这件事本身,推迟到验证码对了那一刻。
 */
export function totpChallengeFor(identifier: string, role: string, mint: () => string, now = Date.now()): string | null {
  if (!totpEnabled(identifier)) return null;
  sweepChallenges(now);
  const token = randomBytes(32).toString('base64url');
  challenges.set(token, { identifier: key(identifier), role, mint, expiresAt: now + CHALLENGE_TTL_MS, attempts: 0 });
  return token;
}

export function completeTotpChallenge(token: string, code: string, now = Date.now()): { role: string; session: string; used: 'totp' | 'recovery' } {
  sweepChallenges(now);
  const challenge = challenges.get(token);
  if (!challenge) throw new Error('The sign-in challenge has expired. Sign in again.');
  const used = verifyTotpOrRecovery(challenge.identifier, code, now);
  if (!used) {
    challenge.attempts += 1;
    if (challenge.attempts >= CHALLENGE_MAX_ATTEMPTS) challenges.delete(token);
    throw new Error('The verification code does not match');
  }
  challenges.delete(token);
  return { role: challenge.role, session: challenge.mint(), used };
}

/** 测试用。 */
export function resetTotpForTests(): void {
  challenges.clear();
  domainDatabase.exec('DELETE FROM manus_totp');
}
