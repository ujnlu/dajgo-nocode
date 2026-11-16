// 产品内的用户管理 —— `manus_accounts`:产品自己建的账号,和交付说明里那张静态评测账号表放在
// 同一张表里看。
//
// 两个来源,一张表:
// - `eval`:契约 `evalAccess.accounts` 里的那几行。启动时按标识 `INSERT OR IGNORE` 进来;它们的
//   口令仍然在 `manus_credentials`(`credential-store.ts`)里,这里的 `password_hash` 为空。
// - `invite` / `oidc`:管理员邀请进来的人、第一次用 SSO 登录的人。口令(如果有)存在这张表上,
//   哈希和评测账号同一套(`account-sign-in.ts` 的 scrypt-v1)。
//
// 登录流程怎么接:`router.ts` 的 `evalSignIn` 先问这里一句(`signInWithAccount`)—— 被停用的账号
// 无论来源都在这一步被拒;自带口令的账号在这一步发票;两者都不是就交还给原来的静态表和
// `resolveAccountSignIn` 那两条路。票据的有效性靠 `credential_version`:停用、重置口令、改角色都
// 让版本加一,`eval-session.ts` 在下一次解析时发现版本对不上就把票作废(`accountSessionVersion`)。
//
// 这个文件不 import `../_core/*`,也不 import `router.ts`。
import { randomBytes, randomUUID, createHash } from 'node:crypto';
import { domainDatabase } from './database';
import { domainPlan } from './plan';
import type { DomainActor } from './types';
import { isAdministrator, roleOptions } from './administration';
import { hashAccountPasscode, verifyAccountPasscode } from './account-sign-in';
import type { EvaluationAccount } from './account-sign-in';
import { mintEvalSession, revokeEvalSessionsForActor, revokeEvalSessionsForCredential } from './eval-session';
import type { EvalCredentialPrincipal } from './eval-session';
import { enqueueOutbox, type IntegrationDeclaration } from './integrations';
import { publicAppUrl } from './value-template-fields';

export type AccountStatus = 'active' | 'disabled';
export type AccountSource = 'invite' | 'eval' | 'oidc';

export type Account = {
  id: string;
  identifier: string;
  displayName: string;
  email: string;
  role: string;
  status: AccountStatus;
  source: AccountSource;
  /** 这一行自己带口令(邀请接受过、或管理员重置过);评测账号的口令在 `manus_credentials`。 */
  hasPassword: boolean;
  /** 还没接受的邀请:到期时间;没有或已接受则为 null。 */
  invitePendingUntil: number | null;
  totpEnabled: boolean;
  createdAt: number;
  updatedAt: number;
  lastSignInAt: number | null;
};

domainDatabase.exec(`
  CREATE TABLE IF NOT EXISTS manus_accounts (
    id TEXT PRIMARY KEY,
    identifier TEXT NOT NULL UNIQUE,
    display_name TEXT NOT NULL DEFAULT '',
    email TEXT NOT NULL DEFAULT '',
    role TEXT NOT NULL,
    status TEXT NOT NULL DEFAULT 'active',
    source TEXT NOT NULL DEFAULT 'invite',
    password_hash TEXT NOT NULL DEFAULT '',
    credential_version INTEGER NOT NULL DEFAULT 1,
    created_at INTEGER NOT NULL,
    updated_at INTEGER NOT NULL,
    last_sign_in_at INTEGER
  );
  CREATE TABLE IF NOT EXISTS manus_account_invites (
    token_hash TEXT PRIMARY KEY,
    account_id TEXT NOT NULL,
    created_by TEXT NOT NULL,
    created_at INTEGER NOT NULL,
    expires_at INTEGER NOT NULL,
    accepted_at INTEGER
  );
  CREATE INDEX IF NOT EXISTS manus_account_invites_account ON manus_account_invites(account_id);
  CREATE TABLE IF NOT EXISTS manus_security_audit (
    id TEXT PRIMARY KEY, actor_id TEXT NOT NULL, identifier TEXT NOT NULL,
    action TEXT NOT NULL, at INTEGER NOT NULL
  );
`);

type Row = {
  id: string; identifier: string; display_name: string; email: string; role: string; status: string;
  source: string; password_hash: string; credential_version: number; created_at: number; updated_at: number;
  last_sign_in_at: number | null;
};

const INVITE_TTL_MS = 7 * 24 * 60 * 60 * 1000;
const EMAIL = /^[^\s<>@,;]+@[^\s<>@,;]+\.[^\s<>@,;]+$/u;

export function normaliseIdentifier(identifier: string): string {
  return identifier.trim().toLocaleLowerCase('en');
}

function evalAccounts(): EvaluationAccount[] {
  return (domainPlan as { evalAccess?: { accounts?: EvaluationAccount[] } }).evalAccess?.accounts ?? [];
}

/** 评测账号有没有在契约里(它们的口令走 `credential-store.ts`,不在这张表上)。 */
export function isEvalAccount(identifier: string): boolean {
  const wanted = normaliseIdentifier(identifier);
  return evalAccounts().some(account => normaliseIdentifier(account.identifier) === wanted);
}

// 静态表进库:一张表看全。`INSERT OR IGNORE` —— 管理员改过的角色/状态不会被下一次启动盖掉。
{
  const now = Date.now();
  const insert = domainDatabase.prepare(`INSERT OR IGNORE INTO manus_accounts
    (id, identifier, display_name, email, role, status, source, password_hash, credential_version, created_at, updated_at)
    VALUES (?, ?, ?, ?, ?, 'active', 'eval', '', 1, ?, ?)`);
  for (const account of evalAccounts()) {
    const identifier = normaliseIdentifier(account.identifier);
    if (!identifier) continue;
    insert.run(`acct_${createHash('sha256').update(identifier).digest('base64url').slice(0, 20)}`, identifier,
      identifier, EMAIL.test(identifier) ? identifier : '', account.role, now, now);
  }
}

function totpEnabledFor(identifier: string): boolean {
  try {
    const row = domainDatabase.prepare('SELECT enabled FROM manus_totp WHERE identifier = ?').get(identifier) as { enabled?: number } | undefined;
    return Number(row?.enabled ?? 0) === 1;
  } catch {
    return false;
  }
}

function pendingInviteUntil(accountId: string, now = Date.now()): number | null {
  const row = domainDatabase.prepare(`SELECT expires_at FROM manus_account_invites
    WHERE account_id = ? AND accepted_at IS NULL AND expires_at > ? ORDER BY created_at DESC LIMIT 1`)
    .get(accountId, now) as { expires_at: number } | undefined;
  return row ? Number(row.expires_at) : null;
}

function toAccount(row: Row): Account {
  return {
    id: row.id, identifier: row.identifier, displayName: row.display_name, email: row.email, role: row.role,
    status: row.status === 'disabled' ? 'disabled' : 'active',
    source: row.source === 'eval' ? 'eval' : row.source === 'oidc' ? 'oidc' : 'invite',
    hasPassword: row.password_hash !== '',
    invitePendingUntil: pendingInviteUntil(row.id),
    totpEnabled: totpEnabledFor(row.identifier),
    createdAt: Number(row.created_at), updatedAt: Number(row.updated_at),
    lastSignInAt: row.last_sign_in_at === null ? null : Number(row.last_sign_in_at),
  };
}

function rowById(id: string): Row | undefined {
  return domainDatabase.prepare('SELECT * FROM manus_accounts WHERE id = ?').get(id) as Row | undefined;
}
function rowByIdentifier(identifier: string): Row | undefined {
  return domainDatabase.prepare('SELECT * FROM manus_accounts WHERE identifier = ?').get(normaliseIdentifier(identifier)) as Row | undefined;
}

/** 全部账号,新建的在前。给其它工作流(配额席位、审计)和管理页用。 */
export function listAccounts(): Account[] {
  return (domainDatabase.prepare('SELECT * FROM manus_accounts ORDER BY created_at DESC, identifier').all() as Row[]).map(toAccount);
}

export function accountByIdentifier(identifier: string): Account | null {
  const row = rowByIdentifier(identifier);
  return row ? toAccount(row) : null;
}

export function accountById(id: string): Account | null {
  const row = rowById(id);
  return row ? toAccount(row) : null;
}

/** 席位数:启用中的账号。配额(`quota.ts` 的 `quotaCheck('users')`)读的就是它。 */
export function usersCount(): number {
  return Number((domainDatabase.prepare("SELECT COUNT(*) AS n FROM manus_accounts WHERE status = 'active'").get() as { n: number }).n);
}

function audit(actorId: string, identifier: string, action: string): void {
  domainDatabase.prepare('INSERT INTO manus_security_audit (id, actor_id, identifier, action, at) VALUES (?, ?, ?, ?, ?)')
    .run(randomUUID(), actorId, normaliseIdentifier(identifier), action, Date.now());
}

/**
 * 安全审计里再记一笔。`manus_security_audit` 是 `audit.ts` 合进审计台的第二张表,而这个文件
 * 之外还有两个动作属于同一族:本人启用/解除二次验证,以及**管理员替别人解除**。最后那一个
 * 恰恰是一个被夺权的管理员会用的动作 —— 它不留痕,审计台上就看不出二次验证是什么时候没的。
 */
export function recordAccountSecurityEvent(actor: DomainActor, identifier: string, action: string): void {
  audit(actor.id, identifier, action);
}

/** 这个身份是从这张表上签出来的(而不是绑定到某条业务记录的评测账号)。 */
export function accountActorFor(account: Pick<Account, 'id' | 'role'>): DomainActor {
  return { id: `user:${account.id}`, role: account.role };
}

function declaredRole(role: string): boolean {
  return roleOptions().some(option => option.id === role);
}

function adminRoles(): Set<string> {
  return new Set(roleOptions().filter(option => isAdministrator({ role: option.id })).map(option => option.id));
}

/** 停用/降级不能把最后一个启用中的管理员账号拿掉,也不能对自己做。 */
function protectAdministrators(target: Row, next: { role?: string; status?: string }, actor: DomainActor): void {
  const admins = adminRoles();
  const wasAdmin = admins.has(target.role) && target.status !== 'disabled';
  const staysAdmin = admins.has(next.role ?? target.role) && (next.status ?? target.status) !== 'disabled';
  if (wasAdmin && !staysAdmin) {
    if (actor.id === accountActorFor(target).id || actor.id === `eval:${target.identifier}`) {
      throw new Error('You cannot disable or downgrade your own administrator account');
    }
    const remaining = (domainDatabase.prepare(`SELECT role FROM manus_accounts WHERE id <> ? AND status = 'active'`).all(target.id) as { role: string }[])
      .filter(row => admins.has(row.role)).length;
    if (remaining === 0) throw new Error('At least one enabled administrator account must remain');
  }
}

async function quotaAllowsInvite(): Promise<string | null> {
  // `quota.ts` 由另一位同事写;找不到就当没有配额。
  try {
    // 非字面量说明符:没有这个文件的产品不该在 typecheck 上背一个 TS2307。
    const specifier = './quota';
    const quota = await import(/* @vite-ignore */ specifier) as { quotaCheck?: (kind: string) => unknown };
    if (typeof quota.quotaCheck !== 'function') return null;
    const verdict = await quota.quotaCheck('users');
    if (verdict === false) return 'The user quota of this plan is exhausted';
    if (verdict && typeof verdict === 'object') {
      const answer = verdict as { ok?: boolean; allowed?: boolean; message?: string; reason?: string };
      if (answer.ok === false || answer.allowed === false) return answer.message ?? answer.reason ?? 'The user quota of this plan is exhausted';
    }
    return null;
  } catch (error) {
    if ((error as { code?: string }).code === 'ERR_MODULE_NOT_FOUND') return null;
    return error instanceof Error ? error.message : null;
  }
}

function inviteLink(token: string): string {
  const base = publicAppUrl() ?? '';
  return `${base}/invite/${token}`;
}

function emailIntegration(): { declarations: IntegrationDeclaration[]; id: string } {
  const declarations = ((domainPlan as { integrations?: IntegrationDeclaration[] }).integrations ?? []);
  const smtp = declarations.find(item => item.kind === 'smtp');
  return { declarations, id: smtp?.id ?? 'email' };
}

export type InviteResult = { account: Account; token: string; link: string; outboxId: string | null; expiresAt: number };

/**
 * 邀请一个人:建一行(或给一个还没接受邀请的现有行再发一次),生成一次性令牌,把链接放进发件箱。
 * 令牌只存哈希;明文只在这个返回值里出现一次(链接同时写进发件箱正文,由邮件送达)。
 */
export async function inviteAccount(
  input: { identifier: string; email?: string; displayName?: string; role: string },
  actor: DomainActor,
): Promise<InviteResult> {
  const identifier = normaliseIdentifier(input.identifier);
  if (!identifier || identifier.length > 200) throw new Error('An identifier is required');
  if (!declaredRole(input.role)) throw new Error('That role is not declared by this product');
  const email = normaliseIdentifier(input.email ?? (EMAIL.test(identifier) ? identifier : ''));
  if (email && !EMAIL.test(email)) throw new Error('The email address is not valid');
  const existing = rowByIdentifier(identifier);
  if (existing && (existing.password_hash !== '' || existing.source === 'eval' || existing.source === 'oidc')) {
    throw new Error('An account with this identifier already exists');
  }
  if (!existing) {
    const refusal = await quotaAllowsInvite();
    if (refusal) throw new Error(refusal);
  }
  const now = Date.now();
  const id = existing?.id ?? `acct_${randomBytes(10).toString('base64url')}`;
  if (existing) {
    domainDatabase.prepare('UPDATE manus_accounts SET display_name = ?, email = ?, role = ?, updated_at = ? WHERE id = ?')
      .run((input.displayName ?? '').trim() || existing.display_name, email || existing.email, input.role, now, id);
  } else {
    domainDatabase.prepare(`INSERT INTO manus_accounts
      (id, identifier, display_name, email, role, status, source, password_hash, credential_version, created_at, updated_at)
      VALUES (?, ?, ?, ?, ?, 'active', 'invite', '', 1, ?, ?)`)
      .run(id, identifier, (input.displayName ?? '').trim() || identifier, email, input.role, now, now);
  }
  const token = randomBytes(32).toString('base64url');
  const expiresAt = now + INVITE_TTL_MS;
  // 重新邀请一个人(上一封丢了、发错了地址、或者角色改了),上一枚令牌就该作废。不删的话两枚
  // 都开门,而管理员点「重新邀请」时想的正是「上一枚不算了」—— 一枚发错地址的链接会一直有效
  // 到七天之后。已经接受过的行不动:它是这个账号建立过口令的凭据。
  domainDatabase.prepare('DELETE FROM manus_account_invites WHERE account_id = ? AND accepted_at IS NULL').run(id);
  domainDatabase.prepare('INSERT INTO manus_account_invites (token_hash, account_id, created_by, created_at, expires_at) VALUES (?, ?, ?, ?, ?)')
    .run(tokenHash(token), id, actor.id, now, expiresAt);
  const link = inviteLink(token);
  const productName = String((domainPlan as { name?: string }).name ?? 'the product');
  const { declarations, id: integration } = emailIntegration();
  const outboxId = email
    ? enqueueOutbox(declarations, {
      integration,
      title: `You are invited to ${productName} / 邀请加入`,
      body: `Open this link to set your password and sign in (valid for 7 days):\n${link}\n\n请打开链接设置口令后登录(7 天内有效)。`,
      payload: { to: email, type: 'invite', accountId: id, link },
    })
    : null;
  audit(actor.id, identifier, 'account_invited');
  return { account: toAccount(rowById(id)!), token, link, outboxId, expiresAt };
}

function tokenHash(token: string): string {
  return createHash('sha256').update(token).digest('base64url');
}

/** 接受邀请页开门前先看一眼:这枚令牌还认不认,认的是谁。 */
export function peekInvite(token: string): { identifier: string; displayName: string; expiresAt: number } | null {
  if (typeof token !== 'string' || token.length < 20 || token.length > 200) return null;
  const row = domainDatabase.prepare(`SELECT i.expires_at, a.identifier, a.display_name, a.status FROM manus_account_invites i
    JOIN manus_accounts a ON a.id = i.account_id WHERE i.token_hash = ? AND i.accepted_at IS NULL`)
    .get(tokenHash(token)) as { expires_at: number; identifier: string; display_name: string; status: string } | undefined;
  if (!row || Number(row.expires_at) <= Date.now() || row.status === 'disabled') return null;
  return { identifier: row.identifier, displayName: row.display_name, expiresAt: Number(row.expires_at) };
}

function validatePassword(password: string): void {
  if (typeof password !== 'string' || password.length < 8 || password.length > 200) {
    throw new Error('Password must contain 8 to 200 characters');
  }
}

/** 接受邀请:设口令,令牌作废。返回账号;发票由调用方(`usersInviteAccept`)做。 */
export function acceptInvite(token: string, password: string): Account {
  validatePassword(password);
  const peeked = peekInvite(token);
  if (!peeked) throw new Error('This invitation is no longer valid');
  const row = rowByIdentifier(peeked.identifier)!;
  const now = Date.now();
  domainDatabase.exec('BEGIN IMMEDIATE');
  try {
    const accepted = domainDatabase.prepare('UPDATE manus_account_invites SET accepted_at = ? WHERE token_hash = ? AND accepted_at IS NULL')
      .run(now, tokenHash(token));
    if (Number(accepted.changes) !== 1) throw new Error('This invitation is no longer valid');
    domainDatabase.prepare(`UPDATE manus_accounts SET password_hash = ?, credential_version = credential_version + 1, updated_at = ? WHERE id = ?`)
      .run(hashAccountPasscode(password), now, row.id);
    domainDatabase.exec('COMMIT');
  } catch (error) {
    domainDatabase.exec('ROLLBACK');
    throw error;
  }
  audit(accountActorFor(row).id, row.identifier, 'invite_accepted');
  return toAccount(rowById(row.id)!);
}

export function setAccountStatus(id: string, status: AccountStatus, actor: DomainActor): Account {
  const row = rowById(id);
  if (!row) throw new Error('Account not found');
  if (status !== 'active' && status !== 'disabled') throw new Error('Unknown status');
  protectAdministrators(row, { status }, actor);
  domainDatabase.prepare('UPDATE manus_accounts SET status = ?, credential_version = credential_version + 1, updated_at = ? WHERE id = ?')
    .run(status, Date.now(), id);
  revokeEvalSessionsForCredential('eval', row.identifier);
  audit(actor.id, row.identifier, status === 'disabled' ? 'account_disabled' : 'account_enabled');
  return toAccount(rowById(id)!);
}

export function setAccountRole(id: string, role: string, actor: DomainActor): Account {
  const row = rowById(id);
  if (!row) throw new Error('Account not found');
  if (!declaredRole(role)) throw new Error('That role is not declared by this product');
  if (row.role === role) return toAccount(row);
  protectAdministrators(row, { role }, actor);
  domainDatabase.prepare('UPDATE manus_accounts SET role = ?, credential_version = credential_version + 1, updated_at = ? WHERE id = ?')
    .run(role, Date.now(), id);
  revokeEvalSessionsForCredential('eval', row.identifier);
  audit(actor.id, row.identifier, 'account_role_changed');
  return toAccount(rowById(id)!);
}

/**
 * 删除一个账号:行、它的邀请、它的二次验证一起走,已经发出去的票立刻作废。
 *
 * 「停用」和「删除」不是一件事:停用留着这一行(审计里那个人还认得出来),删除是把标识让出去 ——
 * 同一个邮箱之后可以被重新邀请。所以邀请要一起删,否则一枚指向已删账号的旧链接会 JOIN 不到行
 * 而永远停在「无效」上,而那一行的 id 已经不存在了,没有人能把它清掉。
 *
 * 管理员保护和停用同一条:删掉最后一个启用中的管理员,和把他停用是同一个后果。
 */
export function deleteAccount(id: string, actor: DomainActor): { ok: true } {
  const row = rowById(id);
  if (!row) throw new Error('Account not found');
  protectAdministrators(row, { status: 'disabled' }, actor);
  domainDatabase.exec('BEGIN IMMEDIATE');
  try {
    domainDatabase.prepare('DELETE FROM manus_account_invites WHERE account_id = ?').run(id);
    domainDatabase.prepare('DELETE FROM manus_accounts WHERE id = ?').run(id);
    domainDatabase.exec('COMMIT');
  } catch (error) {
    domainDatabase.exec('ROLLBACK');
    throw error;
  }
  // 二次验证按标识存(`totp.ts`);那个文件不一定在这份构建里,所以按表名删而不是 import 它。
  try {
    domainDatabase.prepare('DELETE FROM manus_totp WHERE identifier = ?').run(row.identifier);
  } catch { /* 没有 TOTP 的产品没有这张表 */ }
  revokeEvalSessionsForCredential('eval', row.identifier);
  revokeEvalSessionsForActor(accountActorFor(row).id);
  audit(actor.id, row.identifier, 'account_deleted');
  return { ok: true };
}

/** 生成一个临时口令,只在返回值里出现一次;旧票据全部作废。评测账号从此也用这张表上的口令。 */
export function resetAccountPassword(id: string, actor: DomainActor): { account: Account; temporaryPassword: string } {
  const row = rowById(id);
  if (!row) throw new Error('Account not found');
  const temporaryPassword = randomBytes(9).toString('base64url').replace(/[-_]/gu, 'x').slice(0, 12);
  domainDatabase.prepare('UPDATE manus_accounts SET password_hash = ?, credential_version = credential_version + 1, updated_at = ? WHERE id = ?')
    .run(hashAccountPasscode(temporaryPassword), Date.now(), id);
  revokeEvalSessionsForCredential('eval', row.identifier);
  audit(actor.id, row.identifier, 'password_reset');
  return { account: toAccount(rowById(id)!), temporaryPassword };
}

/** 本人改口令(邀请/SSO 账号;评测账号自带口令后也走这里)。 */
export function changeAccountPassword(identifier: string, currentPassword: string, newPassword: string): void {
  validatePassword(newPassword);
  const row = rowByIdentifier(identifier);
  if (!row || row.password_hash === '') throw new Error('Account not found');
  if (!verifyAccountPasscode(row.password_hash, currentPassword)) throw new Error('Current password is invalid');
  if (newPassword === currentPassword) throw new Error('New password must be different');
  domainDatabase.prepare('UPDATE manus_accounts SET password_hash = ?, credential_version = credential_version + 1, updated_at = ? WHERE id = ?')
    .run(hashAccountPasscode(newPassword), Date.now(), row.id);
  revokeEvalSessionsForCredential('eval', row.identifier);
  audit(accountActorFor(row).id, row.identifier, 'password_changed');
}

/** SSO 第一次登录:按邮箱建行。`OIDC_DEFAULT_ROLE` 为空时不建,由调用方拒绝。 */
export function ensureOidcAccount(email: string, displayName: string, defaultRole: string): Account | null {
  const identifier = normaliseIdentifier(email);
  const existing = rowByIdentifier(identifier);
  if (existing) return toAccount(existing);
  if (!defaultRole || !declaredRole(defaultRole)) return null;
  const now = Date.now();
  const id = `acct_${randomBytes(10).toString('base64url')}`;
  domainDatabase.prepare(`INSERT INTO manus_accounts
    (id, identifier, display_name, email, role, status, source, password_hash, credential_version, created_at, updated_at)
    VALUES (?, ?, ?, ?, ?, 'active', 'oidc', '', 1, ?, ?)`)
    .run(id, identifier, displayName.trim() || identifier, identifier, defaultRole, now, now);
  audit(`user:${id}`, identifier, 'account_created_oidc');
  return toAccount(rowById(id)!);
}

export function recordSignIn(identifier: string): void {
  domainDatabase.prepare('UPDATE manus_accounts SET last_sign_in_at = ? WHERE identifier = ?').run(Date.now(), normaliseIdentifier(identifier));
}

/**
 * 票据解析时问的那一句:这个凭据现在的版本是多少。
 *
 * `evalVersion` 是 `credential-store.ts` 给评测账号的版本(没有那张表时为 undefined)。这张表上
 * 的行被停用就答 `null`(票立刻作废);评测账号答它自己的版本,其它账号答这张表的版本。
 * 不在这张表上的标识(契约 `subject` 绑定的业务记录账号)原样交回。
 */
export function accountSessionVersion(identifier: string, evalVersion: number | null | undefined): number | null | undefined {
  const row = rowByIdentifier(identifier);
  if (!row) return evalVersion;
  if (row.status === 'disabled') return null;
  if (row.password_hash === '' && evalVersion !== undefined && evalVersion !== null) return evalVersion;
  return Number(row.credential_version);
}

/** 这张表上的账号发票时带的凭据;版本要和 `accountSessionVersion` 答的一致。 */
export function accountCredential(account: Pick<Account, 'identifier'>): EvalCredentialPrincipal {
  const row = rowByIdentifier(account.identifier);
  return { provider: 'eval', identifier: account.identifier, version: row ? Number(row.credential_version) : 1 };
}

export function mintAccountSession(account: Account): string {
  recordSignIn(account.identifier);
  return mintEvalSession(accountActorFor(account), { credential: accountCredential(account) });
}

export type AccountSignIn =
  | { kind: 'none' }
  | { kind: 'rejected'; reason: 'disabled' | 'password' }
  | { kind: 'account'; account: Account; actor: DomainActor; mint: () => string };

/**
 * `evalSignIn` 的第一问。
 * - 表上没有这个标识 → `none`(交给静态表和记录账号)。
 * - 停用了 → `rejected`,不管口令、不管来源。
 * - 这一行自己带口令 → 口令对了给 `account`(带一个 `mint` 闭包,TOTP 那一步决定什么时候发票),
 *   错了 `rejected`。
 * - 评测账号没有自己的口令 → `none`,静态表接着验。
 */
export function signInWithAccount(identifier: string, passcode: string): AccountSignIn {
  const row = rowByIdentifier(identifier);
  if (!row) return { kind: 'none' };
  if (row.status === 'disabled') return { kind: 'rejected', reason: 'disabled' };
  if (row.password_hash === '') return { kind: 'none' };
  if (typeof passcode !== 'string' || !passcode || passcode.length > 200 || !verifyAccountPasscode(row.password_hash, passcode)) {
    return { kind: 'rejected', reason: 'password' };
  }
  const account = toAccount(row);
  return { kind: 'account', account, actor: accountActorFor(account), mint: () => mintAccountSession(account) };
}

/** 一个标识现在能不能登录(评测账号那条路在验完口令后也问这一句)。 */
export function accountAllowsSignIn(identifier: string): boolean {
  const row = rowByIdentifier(identifier);
  return !row || row.status !== 'disabled';
}

/** 测试用。 */
export function resetAccountsForTests(): void {
  domainDatabase.exec('DELETE FROM manus_account_invites; DELETE FROM manus_accounts; DELETE FROM manus_security_audit;');
}
