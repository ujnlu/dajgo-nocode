import test from 'node:test';
import assert from 'node:assert/strict';
import { register } from 'node:module';
import { mkdtemp, rm } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { createSign, generateKeyPairSync } from 'node:crypto';

// identity 三件事,执行而不是读源码。
//
// 只有跑起来才证得了的部分:
// - 账号生命周期是一条**带票据**的链 —— 邀请出来的令牌进了发件箱、接受之后那个口令真的能换到
//   一张 `eval-session.ts` 认得的票、停用/重置/改角色之后**旧票立刻作废**。中间任何一环只读
//   源码都看不出来:`credential_version` 加一和「票被作废」之间隔着 `accountSessionVersion`,
//   而那个函数的三个分支(不在表上 / 停用 / 自带口令)是登录能不能被撤销的全部。
// - 令牌的三种坏情况(过期、用过、伪造)走的是同一个 `peekInvite`,而它们的判据分别在
//   `expires_at`、`accepted_at` 和哈希查不到 —— 读源码只能看见三个 `if`。
// - TOTP 是算术:RFC 6238 的 ±1 步容差、同一时间步不可重放、恢复码一次性。这四条只有把
//   `totpCode()` 算出来的码喂进去才是证据。
// - OIDC 换码这条路上有五个可以静默失效的判据(state、nonce、iss、aud、签名)。用假的传输层
//   把发现文档 / 令牌端点 / JWKS 都换掉,五条挨个反着走一遍。
//
// 登录那一段照 `router.ts` 的 `evalSignIn` 串:`signInWithAccount` → `totpChallengeFor` →
// `mint()`,票据的解析带上 `currentVersion: accountSessionVersion`(`localSessionOptions()` 里
// 就是这一句)。这个文件不 import `users-router.ts` —— 适配器目录里 zod 不可解析。
const HERE = path.dirname(fileURLToPath(import.meta.url));
const ADAPTER = path.join(HERE, '../../shared/ProviderAdapters/local-sqlite/server/manus-domain');

const unsupported = process.features.typescript
  ? false
  : 'this Node has no built-in TypeScript stripping (22.18+ / 23.6+)';

let users = null;
let totp = null;
let oidc = null;
let session = null;
let integrations = null;
let database = null;

const ISSUER = 'https://idp.example.test';
const APP_URL = 'https://app.example.test';

test.before(async () => {
  if (unsupported) return;
  process.env.APP_DATA_DIR = await mkdtemp(path.join(tmpdir(), 'forge-users-'));
  process.env.APP_PUBLIC_URL = APP_URL;
  delete process.env.JWT_SECRET;
  register('./adapter-resolver.mjs', import.meta.url);
  ({ domainDatabase: database } = await import(path.join(ADAPTER, 'database.ts')));
  users = await import(path.join(ADAPTER, 'users.ts'));
  totp = await import(path.join(ADAPTER, 'totp.ts'));
  oidc = await import(path.join(ADAPTER, 'oidc.ts'));
  session = await import(path.join(ADAPTER, 'eval-session.ts'));
  integrations = await import(path.join(ADAPTER, 'integrations.ts'));
});

test.after(async () => {
  if (unsupported) return;
  await rm(process.env.APP_DATA_DIR, { recursive: true, force: true }).catch(() => {});
});

// 每个用例从一张空账号表开始。不这么做的话第三个用例就会撞上配额 —— `inviteAccount` 会问
// `quota.ts` 一句(`Plan Free allows 5 seats`),而那是别人的数字,不是这里要考的东西。
test.beforeEach(() => {
  if (unsupported) return;
  users.resetAccountsForTests();
  totp.resetTotpForTests();
  session.resetEvalSessions();
  oidc.resetOidcForTests();
});

/** 契约夹具里 `operator` 是 `access: '*'`,也就是管理员;`member` / `submitter` 不是。 */
const admin = { id: 'user:probe-admin', role: 'operator' };

/** `router.ts` 的 `localSessionOptions()` 里那一句 —— 票据有效性问的就是账号表。 */
function sessionOptions() {
  return { currentVersion: principal => users.accountSessionVersion(principal.identifier, undefined) };
}

/** `evalSignIn` 的那一段,照抄成一个函数:表上的账号 → TOTP 挑战或票据。 */
function signIn(identifier, passcode, now = Date.now()) {
  const own = users.signInWithAccount(identifier, passcode);
  if (own.kind !== 'account') return own;
  const challenge = totp.totpChallengeFor(own.account.identifier, own.account.role, own.mint, now);
  if (challenge) return { kind: 'totp', challenge, role: own.account.role };
  return { kind: 'session', session: own.mint(), role: own.account.role };
}

function actorOf(ticket) {
  return session.resolveEvalSession(ticket, sessionOptions());
}

test('账号生命周期:邀请 → 发件箱 → peek → 接受设口令 → 登录 → 停用 → 重置 → 改角色 → 删除', { skip: unsupported }, async () => {
  const invited = await users.inviteAccount(
    { identifier: 'Chen@Example.Test', displayName: '陈工', role: 'member' }, admin,
  );
  assert.equal(invited.account.identifier, 'chen@example.test', '标识入库前小写归一');
  assert.equal(invited.account.status, 'active');
  assert.equal(invited.account.hasPassword, false, '还没设口令');
  assert.equal(invited.account.source, 'invite');
  assert.ok(invited.account.invitePendingUntil > Date.now(), '邀请挂着');
  assert.equal(invited.link, `${APP_URL}/invite/${invited.token}`);
  assert.ok(invited.token.length >= 32, '令牌是随机的,不是可猜的序号');

  // 令牌只存哈希:库里那一行不含明文。
  const stored = database.prepare('SELECT token_hash FROM manus_account_invites WHERE account_id = ?')
    .all(invited.account.id);
  assert.equal(stored.length, 1);
  assert.notEqual(stored[0].token_hash, invited.token, '明文令牌不落库');

  // 并进了发件箱,链接在正文里 —— 邮件送的就是这一条。
  assert.ok(invited.outboxId, '有邮箱的邀请要进发件箱');
  const message = integrations.getOutbox(invited.outboxId);
  assert.ok(message.body.includes(invited.link), '正文里带着链接');
  assert.equal(message.status, 'pending');
  // 收件人在库里那一行上:`OutboxRow.payload` 是一份四个键的投影(entity/recordId/
  // recipientRoles/recipientIds),`to` 不在投影里但在存储里 —— 投递读的是存储那一份。
  const queued = JSON.parse(database.prepare('SELECT payload FROM manus_outbox WHERE id = ?').get(invited.outboxId).payload);
  assert.equal(queued.to, 'chen@example.test');
  assert.equal(queued.type, 'invite');
  assert.equal(queued.link, invited.link);
  assert.equal(queued.accountId, invited.account.id);

  // 没有邮箱的标识:令牌照发(管理员把链接自己转过去),但不进发件箱 —— 发件箱里一条
  // 收件人为空的邮件不是「发了」。
  const offline = await users.inviteAccount({ identifier: 'workshop-floor-1', role: 'member' }, admin);
  assert.equal(offline.outboxId, null);
  assert.ok(offline.link.endsWith(`/invite/${offline.token}`));
  assert.equal(users.peekInvite(offline.token).identifier, 'workshop-floor-1');
  users.deleteAccount(offline.account.id, admin);

  // peek:接受页开门前先问一句这枚令牌是给谁的。
  const peeked = users.peekInvite(invited.token);
  assert.equal(peeked.identifier, 'chen@example.test');
  assert.equal(peeked.displayName, '陈工');
  assert.equal(peeked.expiresAt, invited.expiresAt);

  // 太短的口令拒掉,而且拒掉之后令牌还在。
  assert.throws(() => users.acceptInvite(invited.token, 'short'), /8 to 200/u);
  assert.ok(users.peekInvite(invited.token), '被拒的那一次不作废令牌');

  const accepted = users.acceptInvite(invited.token, 'first-passcode');
  assert.equal(accepted.hasPassword, true);
  assert.equal(accepted.invitePendingUntil, null, '接受之后邀请不再挂着');
  assert.equal(users.peekInvite(invited.token), null, '令牌一次性');

  // 登录:走 `evalSignIn` 那一串,拿到的是一张服务端登记过的票。
  const wrong = signIn('chen@example.test', 'not-the-passcode');
  assert.equal(wrong.kind, 'rejected');
  assert.equal(wrong.reason, 'password');
  const first = signIn('CHEN@example.test', 'first-passcode');
  assert.equal(first.kind, 'session', '大小写不同的标识是同一个人');
  assert.equal(first.role, 'member');
  assert.deepEqual(actorOf(first.session), { id: `user:${accepted.id}`, role: 'member' });
  assert.ok(users.accountByIdentifier('chen@example.test').lastSignInAt, '登录时间记下来了');

  // 停用:登录被拒(不问口令),而且**已经发出去的票立刻作废**。
  const disabled = users.setAccountStatus(accepted.id, 'disabled', admin);
  assert.equal(disabled.status, 'disabled');
  assert.equal(actorOf(first.session), null, '停用之后旧票不认');
  const refused = signIn('chen@example.test', 'first-passcode');
  assert.equal(refused.kind, 'rejected');
  assert.equal(refused.reason, 'disabled', '停用的账号不是「口令不对」');
  assert.equal(users.accountAllowsSignIn('chen@example.test'), false);
  assert.equal(users.usersCount(), 0, '席位数只数启用中的');

  users.setAccountStatus(accepted.id, 'active', admin);
  assert.equal(signIn('chen@example.test', 'first-passcode').kind, 'session', '恢复之后照旧能登');
  assert.equal(users.usersCount(), 1);

  // 重置口令:旧口令立刻失效,临时口令只在返回值里出现一次。
  const before = signIn('chen@example.test', 'first-passcode');
  assert.equal(before.kind, 'session');
  const reset = users.resetAccountPassword(accepted.id, admin);
  assert.ok(reset.temporaryPassword.length >= 8);
  assert.equal(actorOf(before.session), null, '重置口令作废旧票');
  assert.equal(signIn('chen@example.test', 'first-passcode').reason, 'password', '旧口令失效');
  const withTemporary = signIn('chen@example.test', reset.temporaryPassword);
  assert.equal(withTemporary.kind, 'session', '临时口令可用');

  // 本人改口令:要拿得出当前口令,新口令不能和旧的一样。
  assert.throws(() => users.changeAccountPassword('chen@example.test', 'nope-not-it', 'second-passcode'), /Current password/u);
  assert.throws(() => users.changeAccountPassword('chen@example.test', reset.temporaryPassword, reset.temporaryPassword), /different/u);
  users.changeAccountPassword('chen@example.test', reset.temporaryPassword, 'second-passcode');
  assert.equal(actorOf(withTemporary.session), null, '改口令作废旧票');
  const renewed = signIn('chen@example.test', 'second-passcode');
  assert.equal(renewed.kind, 'session');

  // 改角色:票据里的角色跟着变 —— 旧票作废,重登拿到的是新角色。
  const promoted = users.setAccountRole(accepted.id, 'submitter', admin);
  assert.equal(promoted.role, 'submitter');
  assert.equal(actorOf(renewed.session), null, '改角色作废旧票');
  const afterRole = signIn('chen@example.test', 'second-passcode');
  assert.equal(afterRole.role, 'submitter');
  assert.equal(actorOf(afterRole.session).role, 'submitter', '票据里的角色是服务端定的那个');
  assert.throws(() => users.setAccountRole(accepted.id, 'no-such-role', admin), /not declared/u);

  // 删除:行没了、邀请没了、票没了、登录回到「不认识这个标识」。
  users.deleteAccount(accepted.id, admin);
  assert.equal(users.accountById(accepted.id), null);
  assert.equal(users.accountByIdentifier('chen@example.test'), null);
  assert.equal(actorOf(afterRole.session), null, '删除之后旧票不认');
  assert.equal(signIn('chen@example.test', 'second-passcode').kind, 'none', '标识不在表上,交还给静态表那条路');
  assert.equal(
    database.prepare('SELECT COUNT(*) AS n FROM manus_account_invites WHERE account_id = ?').get(accepted.id).n, 0,
    '账号的邀请一起走',
  );
  assert.throws(() => users.deleteAccount(accepted.id, admin), /not found/u);
});

test('邀请令牌:过期、用过、伪造、给停用账号的,四种都不认', { skip: unsupported }, async () => {
  const expired = await users.inviteAccount({ identifier: 'expired@example.test', role: 'member' }, admin);
  database.prepare('UPDATE manus_account_invites SET expires_at = ? WHERE account_id = ?')
    .run(Date.now() - 1000, expired.account.id);
  assert.equal(users.peekInvite(expired.token), null, '过期的令牌 peek 不到');
  assert.throws(() => users.acceptInvite(expired.token, 'long-enough-passcode'), /no longer valid/u);
  assert.equal(users.accountByIdentifier('expired@example.test').hasPassword, false, '拒了就不该留下口令');

  const once = await users.inviteAccount({ identifier: 'once@example.test', role: 'member' }, admin);
  users.acceptInvite(once.token, 'long-enough-passcode');
  assert.throws(() => users.acceptInvite(once.token, 'another-passcode'), /no longer valid/u);
  assert.equal(
    users.signInWithAccount('once@example.test', 'another-passcode').reason, 'password',
    '第二次接受没有改掉口令',
  );

  // 伪造:同样长度、同样字母表,只是没有人签发过。
  const forged = `${once.token.slice(0, -1)}${once.token.endsWith('A') ? 'B' : 'A'}`;
  assert.equal(users.peekInvite(forged), null);
  assert.throws(() => users.acceptInvite(forged, 'long-enough-passcode'), /no longer valid/u);
  for (const rubbish of ['', 'x', 'x'.repeat(400), null, undefined, 42]) {
    assert.equal(users.peekInvite(rubbish), null, `${String(rubbish)} 不该被当成令牌`);
  }

  // 邀请发出去之后账号被停用:链接不该还开门。
  const pending = await users.inviteAccount({ identifier: 'pending@example.test', role: 'member' }, admin);
  users.setAccountStatus(pending.account.id, 'disabled', admin);
  assert.equal(users.peekInvite(pending.token), null, '停用账号的邀请不认');
  assert.throws(() => users.acceptInvite(pending.token, 'long-enough-passcode'), /no longer valid/u);

  // 重新邀请同一个人:上一枚令牌作废,只有最新那一枚开门。
  const first = await users.inviteAccount({ identifier: 'again@example.test', role: 'member' }, admin);
  const second = await users.inviteAccount({ identifier: 'again@example.test', role: 'submitter' }, admin);
  assert.equal(first.account.id, second.account.id, '还没接受的行不重复建');
  assert.equal(users.peekInvite(second.token).identifier, 'again@example.test');
  assert.equal(users.peekInvite(first.token), null, '重新邀请作废上一枚令牌');
  // 已经有口令的人不能被「邀请」覆盖掉。
  users.acceptInvite(second.token, 'long-enough-passcode');
  await assert.rejects(() => users.inviteAccount({ identifier: 'again@example.test', role: 'member' }, admin), /already exists/u);
});

test('票据版本:不在表上的标识原样交回、停用答 null、自带口令的答自己的版本', { skip: unsupported }, async () => {
  // `router.ts` 的 `localSessionOptions()` 把 `credentialStore.getCredentialVersion()` 的答案
  // 递进来。这三个分支决定一张票在下一次请求时还认不认,而它们只在这一个函数里。
  assert.equal(users.accountSessionVersion('not-on-this-table@example.test', 7), 7, '不认识的标识原样交回');
  assert.equal(users.accountSessionVersion('not-on-this-table@example.test', undefined), undefined);
  const invited = await users.inviteAccount({ identifier: 'versioned@example.test', role: 'member' }, admin);
  // 还没设口令(和一个只在静态表上有口令的评测账号同形状):答的是评测那一侧的版本。
  assert.equal(users.accountSessionVersion('versioned@example.test', 5), 5, '没有本地口令时不抢答');
  const account = users.acceptInvite(invited.token, 'long-enough-passcode');
  const own = users.accountSessionVersion('versioned@example.test', 5);
  assert.notEqual(own, 5, '有了本地口令,答的是这张表的版本');
  assert.equal(own, users.accountCredential(account).version);
  users.setAccountStatus(account.id, 'disabled', admin);
  assert.equal(users.accountSessionVersion('versioned@example.test', 5), null, '停用一律 null');
  users.setAccountStatus(account.id, 'active', admin);
  assert.ok(users.accountSessionVersion('versioned@example.test', 5) > own, '每一次改动都让版本前进');
});

test('安全审计:账号这一族的每个动作都留一行', { skip: unsupported }, async () => {
  const actions = () => database.prepare('SELECT action, identifier, actor_id FROM manus_security_audit ORDER BY at, rowid').all();
  const invited = await users.inviteAccount({ identifier: 'audited@example.test', role: 'member' }, admin);
  const account = users.acceptInvite(invited.token, 'long-enough-passcode');
  users.setAccountStatus(account.id, 'disabled', admin);
  users.setAccountStatus(account.id, 'active', admin);
  users.setAccountRole(account.id, 'submitter', admin);
  users.resetAccountPassword(account.id, admin);
  // 管理员替别人解除二次验证 —— `users-router.ts` 的 `usersTotpDisable` 记的就是这一句。
  users.recordAccountSecurityEvent(admin, account.identifier, 'totp_disabled_by_administrator');
  users.deleteAccount(account.id, admin);
  assert.deepEqual(actions().map(row => row.action), [
    'account_invited', 'invite_accepted', 'account_disabled', 'account_enabled',
    'account_role_changed', 'password_reset', 'totp_disabled_by_administrator', 'account_deleted',
  ]);
  assert.ok(actions().every(row => row.identifier === 'audited@example.test'), '每一行都指着这个人');
  assert.equal(actions().filter(row => row.actor_id === admin.id).length, 7, '除了本人接受邀请那一行,都是管理员做的');
});

test('管理员保护:不能停用/降级自己,也不能拿掉最后一个管理员', { skip: unsupported }, async () => {
  const first = await users.inviteAccount({ identifier: 'boss@example.test', role: 'operator' }, admin);
  const boss = users.acceptInvite(first.token, 'long-enough-passcode');
  const self = { id: `user:${boss.id}`, role: 'operator' };
  assert.throws(() => users.setAccountStatus(boss.id, 'disabled', self), /your own administrator account/u);
  assert.throws(() => users.setAccountRole(boss.id, 'member', self), /your own administrator account/u);
  assert.throws(() => users.setAccountStatus(boss.id, 'disabled', admin), /At least one enabled administrator/u);
  assert.throws(() => users.deleteAccount(boss.id, admin), /At least one enabled administrator/u);

  // 有第二个管理员之后就放行了。
  const spare = await users.inviteAccount({ identifier: 'deputy@example.test', role: 'operator' }, admin);
  users.acceptInvite(spare.token, 'long-enough-passcode');
  assert.equal(users.setAccountRole(boss.id, 'member', admin).role, 'member');
  users.deleteAccount(boss.id, admin);
  assert.equal(users.accountById(boss.id), null);
  // 剩下的这一个是最后一个管理员:换个人来删也一样不行。
  assert.throws(() => users.deleteAccount(users.accountByIdentifier('deputy@example.test').id,
    { id: 'user:someone-else', role: 'operator' }), /At least one enabled administrator/u);
});

test('TOTP:enroll → confirm 拿恢复码 → 验证码/恢复码/错码 → RFC 6238 的时间窗 → 停用', { skip: unsupported }, () => {
  const who = 'totp@example.test';
  const begun = totp.beginTotpEnrollment(who, '示例产品');
  assert.match(begun.secret, /^[A-Z2-7]{32}$/u, 'base32 的 20 字节 secret');
  assert.match(begun.otpauth, /^otpauth:\/\/totp\//u);
  const parsed = new URL(begun.otpauth.replace('otpauth://', 'https://'));
  assert.equal(parsed.searchParams.get('secret'), begun.secret);
  assert.equal(parsed.searchParams.get('issuer'), '示例产品');
  assert.equal(parsed.searchParams.get('digits'), '6');
  assert.equal(parsed.searchParams.get('period'), '30');
  assert.equal(decodeURIComponent(parsed.pathname.slice(1)), `示例产品:${who}`);
  assert.deepEqual(totp.totpStatus(who), { enabled: false, pending: true, recoveryRemaining: 0, confirmedAt: null });
  assert.equal(totp.totpEnabled(who), false, '确认之前不生效');

  // secret 不明文落库。
  const stored = database.prepare('SELECT secret_ciphertext FROM manus_totp WHERE identifier = ?').get(who);
  assert.ok(!stored.secret_ciphertext.includes(begun.secret), 'secret 是密文存的');

  const at = Date.UTC(2026, 8, 11, 12, 0, 0);
  assert.throws(() => totp.confirmTotpEnrollment(who, '000001', at), /does not match/u);
  const confirmed = totp.confirmTotpEnrollment(who, totp.totpCode(begun.secret, at), at);
  assert.equal(confirmed.recoveryCodes.length, 8);
  assert.equal(new Set(confirmed.recoveryCodes).size, 8, '八个不重样');
  for (const code of confirmed.recoveryCodes) assert.match(code, /^[0-9A-F]{5}-[0-9A-F]{5}$/u);
  const status = totp.totpStatus(who);
  assert.equal(status.enabled, true);
  assert.equal(status.pending, false);
  assert.equal(status.recoveryRemaining, 8);
  assert.equal(status.confirmedAt, at);
  assert.equal(totp.totpEnabled(who), true);
  assert.throws(() => totp.beginTotpEnrollment(who, '示例产品'), /already enabled/u);

  // 恢复码只存哈希。
  const row = database.prepare('SELECT recovery_hashes FROM manus_totp WHERE identifier = ?').get(who);
  for (const code of confirmed.recoveryCodes) assert.ok(!row.recovery_hashes.includes(code), '恢复码不明文落库');

  // 正确的验证码 → 'totp';同一枚再来一次 → null(同一时间步不可重放)。
  const later = at + 60_000;
  assert.equal(totp.verifyTotpOrRecovery(who, totp.totpCode(begun.secret, later), later), 'totp');
  assert.equal(totp.verifyTotpOrRecovery(who, totp.totpCode(begun.secret, later), later), null, '同一时间步只认一次');
  assert.equal(totp.verifyTotpOrRecovery(who, '000000'.replace(totp.totpCode(begun.secret, later)[0], '9'), later), null, '错码 null');

  // 恢复码:第一次 'recovery',同一枚第二次 null,其它的还在。
  const [spent, spare] = confirmed.recoveryCodes;
  assert.equal(totp.verifyTotpOrRecovery(who, spent.toLowerCase(), later), 'recovery', '大小写和分隔符不计较');
  assert.equal(totp.verifyTotpOrRecovery(who, spent, later), null, '恢复码一次性');
  assert.equal(totp.totpStatus(who).recoveryRemaining, 7);
  assert.equal(totp.verifyTotpOrRecovery(who, spare.replace('-', ''), later), 'recovery');
  assert.equal(totp.totpStatus(who).recoveryRemaining, 6);

  // 时间窗:前后各一步收,再远就不收(RFC 6238 §5.2 的容差)。
  const step = 30_000;
  const now = at + 10 * step;
  assert.equal(totp.totpMatchStep(begun.secret, totp.totpCode(begun.secret, now), now), Math.floor(now / 1000 / 30));
  assert.equal(totp.totpMatchStep(begun.secret, totp.totpCode(begun.secret, now - step), now), Math.floor(now / 1000 / 30) - 1);
  assert.equal(totp.totpMatchStep(begun.secret, totp.totpCode(begun.secret, now + step), now), Math.floor(now / 1000 / 30) + 1);
  assert.equal(totp.totpMatchStep(begun.secret, totp.totpCode(begun.secret, now - 2 * step), now), null, '两步之前不收');
  assert.equal(totp.totpMatchStep(begun.secret, totp.totpCode(begun.secret, now + 2 * step), now), null, '两步之后不收');
  assert.equal(totp.totpMatchStep(begun.secret, '12345', now), null, '五位数不是验证码');
  assert.equal(totp.totpMatchStep(begun.secret, 'abcdef', now), null);
  // 挪一步之后的码照收(还没用过的时间步)。
  assert.equal(totp.verifyTotpOrRecovery(who, totp.totpCode(begun.secret, now - step), now), 'totp');
  assert.equal(totp.verifyTotpOrRecovery(who, totp.totpCode(begun.secret, now - step), now), null, '用过的步不能倒回来');

  // 停用:状态回到未启用,验证一律 null。
  totp.disableTotp(who);
  assert.deepEqual(totp.totpStatus(who), { enabled: false, pending: false, recoveryRemaining: 0, confirmedAt: null });
  assert.equal(totp.totpEnabled(who), false);
  assert.equal(totp.verifyTotpOrRecovery(who, totp.totpCode(begun.secret, now), now), null, '停用之后码不认');
  assert.equal(totp.verifyTotpOrRecovery(who, confirmed.recoveryCodes[2], now), null, '停用之后恢复码不认');
  assert.equal(totp.verifyTotpOrRecovery('nobody@example.test', '123456'), null, '没启用的人一律 null');
  // 重新 enroll 拿的是另一把 secret。
  const again = totp.beginTotpEnrollment(who, '示例产品');
  assert.notEqual(again.secret, begun.secret);
  totp.disableTotp(who);
});

test('登录第二步:启用 TOTP 之后口令只换到一枚挑战,验完码才发票', { skip: unsupported }, async () => {
  const invited = await users.inviteAccount({ identifier: 'twofactor@example.test', role: 'member' }, admin);
  const account = users.acceptInvite(invited.token, 'long-enough-passcode');
  const at = Date.UTC(2026, 8, 11, 13, 0, 0);
  const enrollment = totp.beginTotpEnrollment(account.identifier, '示例产品');
  totp.confirmTotpEnrollment(account.identifier, totp.totpCode(enrollment.secret, at), at);
  assert.equal(users.accountByIdentifier(account.identifier).totpEnabled, true, '账号表上看得见');

  const now = at + 5 * 60_000;
  const attempt = signIn(account.identifier, 'long-enough-passcode', now);
  assert.equal(attempt.kind, 'totp', '口令对了也不直接发票');
  assert.ok(attempt.challenge);
  assert.throws(() => totp.completeTotpChallenge(attempt.challenge, '000000', now), /does not match/u);
  const done = totp.completeTotpChallenge(attempt.challenge, totp.totpCode(enrollment.secret, now), now);
  assert.equal(done.used, 'totp');
  assert.equal(done.role, 'member');
  assert.deepEqual(actorOf(done.session), { id: `user:${account.id}`, role: 'member' });
  assert.throws(() => totp.completeTotpChallenge(attempt.challenge, totp.totpCode(enrollment.secret, now), now),
    /expired/u, '挑战一次性');

  // 错五次之后这枚挑战作废 —— 再对的码也换不回来。
  const brute = signIn(account.identifier, 'long-enough-passcode', now);
  for (let attemptNumber = 0; attemptNumber < 5; attemptNumber += 1) {
    assert.throws(() => totp.completeTotpChallenge(brute.challenge, '000000', now));
  }
  assert.throws(() => totp.completeTotpChallenge(brute.challenge, totp.totpCode(enrollment.secret, now + 60_000), now + 60_000),
    /expired/u, '五次之后挑战没了');

  // 过期的挑战。
  const stale = signIn(account.identifier, 'long-enough-passcode', now);
  assert.throws(() => totp.completeTotpChallenge(stale.challenge, totp.totpCode(enrollment.secret, now + 6 * 60_000), now + 6 * 60_000),
    /expired/u);

  // 口令错的时候一枚挑战都不发。
  assert.equal(signIn(account.identifier, 'wrong-passcode', now).kind, 'rejected');
  // 恢复码也走同一条路。重新注册要先解除 —— 已启用的账号 begin 会被拒。
  assert.throws(() => totp.beginTotpEnrollment(account.identifier, '示例产品'), /already enabled/u);
  totp.disableTotp(account.identifier);
  assert.equal(signIn(account.identifier, 'long-enough-passcode', now).kind, 'session', '解除之后口令直接换票');
  const fresh = totp.beginTotpEnrollment(account.identifier, '示例产品');
  const codes = totp.confirmTotpEnrollment(account.identifier, totp.totpCode(fresh.secret, now), now).recoveryCodes;
  assert.notEqual(fresh.secret, enrollment.secret, '重新注册换一把 secret');
  const recovered = signIn(account.identifier, 'long-enough-passcode', now + 60_000);
  assert.equal(recovered.kind, 'totp');
  const byRecovery = totp.completeTotpChallenge(recovered.challenge, codes[0], now + 60_000);
  assert.equal(byRecovery.used, 'recovery');
  assert.ok(actorOf(byRecovery.session));

  // 停用账号之后,挑战再对也换不到能用的票。
  const dangling = signIn(account.identifier, 'long-enough-passcode', now + 120_000);
  users.setAccountStatus(account.id, 'disabled', admin);
  const late = totp.completeTotpChallenge(dangling.challenge, totp.totpCode(fresh.secret, now + 120_000), now + 120_000);
  assert.equal(actorOf(late.session), null, '停用的账号换不到能用的票');
  users.deleteAccount(account.id, admin);
  totp.disableTotp('twofactor@example.test');
});

// ── OIDC ─────────────────────────────────────────────────────────────────────────────

const keys = generateKeyPairSync('rsa', { modulusLength: 2048 });
const publicJwk = { ...keys.publicKey.export({ format: 'jwk' }), kid: 'probe-key', alg: 'RS256', use: 'sig' };

function idToken(claims, { kid = 'probe-key' } = {}) {
  const header = Buffer.from(JSON.stringify({ alg: 'RS256', typ: 'JWT', kid })).toString('base64url');
  const payload = Buffer.from(JSON.stringify(claims)).toString('base64url');
  const signature = createSign('sha256').update(`${header}.${payload}`).sign(keys.privateKey).toString('base64url');
  return `${header}.${payload}.${signature}`;
}

const DISCOVERY = {
  issuer: ISSUER,
  authorization_endpoint: `${ISSUER}/authorize`,
  token_endpoint: `${ISSUER}/token`,
  userinfo_endpoint: `${ISSUER}/userinfo`,
  jwks_uri: `${ISSUER}/jwks`,
  token_endpoint_auth_methods_supported: ['client_secret_basic'],
};

/** 假的 IdP:发现文档、JWKS、令牌端点、userinfo 四条,记下每一次请求。 */
function fakeIdp({ token = () => ({}), userinfo = null, discovery = DISCOVERY } = {}) {
  const requests = [];
  const json = value => ({ ok: true, status: 200, json: async () => value });
  const transport = async (url, init = {}) => {
    const target = String(url);
    requests.push({ url: target, init, body: init.body ? Object.fromEntries(new URLSearchParams(init.body)) : null });
    if (target.endsWith('/.well-known/openid-configuration')) return json(discovery);
    if (target === discovery.jwks_uri) return json({ keys: [publicJwk] });
    if (target === discovery.token_endpoint) {
      const answer = token(Object.fromEntries(new URLSearchParams(init.body)));
      return answer.status ? { ok: false, status: answer.status, json: async () => ({}) } : json(answer);
    }
    if (target === discovery.userinfo_endpoint) {
      return userinfo ? json(userinfo) : { ok: false, status: 404, json: async () => ({}) };
    }
    throw new Error(`unexpected request to ${target}`);
  };
  return { transport, requests };
}

function configureOidc(overrides = {}) {
  process.env.OIDC_ISSUER = ISSUER;
  process.env.OIDC_CLIENT_ID = 'probe-client';
  process.env.OIDC_CLIENT_SECRET = 'probe-secret';
  delete process.env.OIDC_DEFAULT_ROLE;
  delete process.env.OIDC_SCOPES;
  delete process.env.OIDC_LABEL;
  delete process.env.OIDC_REDIRECT_URI;
  for (const [name, value] of Object.entries(overrides)) {
    if (value === null) delete process.env[name];
    else process.env[name] = value;
  }
  oidc.resetOidcForTests();
}

test('OIDC:oidcEnabled 缺环境变量为 false,配齐为 true', { skip: unsupported }, () => {
  const saved = { ...process.env };
  for (const name of ['OIDC_ISSUER', 'OIDC_CLIENT_ID', 'OIDC_CLIENT_SECRET']) delete process.env[name];
  assert.equal(oidc.oidcEnabled(), false, '一个都没配');
  assert.equal(oidc.oidcConfig(), null);
  process.env.OIDC_ISSUER = ISSUER;
  assert.equal(oidc.oidcEnabled(), false, '只有 issuer 不算配好');
  process.env.OIDC_CLIENT_ID = 'probe-client';
  assert.equal(oidc.oidcEnabled(), false, '缺 client_secret');
  process.env.OIDC_CLIENT_SECRET = 'probe-secret';
  assert.equal(oidc.oidcEnabled(), true);
  assert.equal(oidc.oidcLabel(), 'SSO', '没配 label 就叫 SSO');
  process.env.OIDC_ISSUER = 'not a url';
  assert.equal(oidc.oidcEnabled(), false, 'issuer 不是 URL 不算配好');
  process.env.OIDC_ISSUER = `${ISSUER}/`;
  assert.equal(oidc.oidcConfig().issuer, ISSUER, '末尾的斜杠去掉');
  assert.equal(oidc.oidcConfig().redirectUri, `${APP_URL}/api/oidc/callback`);
  assert.equal(oidc.oidcConfig().scopes, 'openid email profile');
  process.env.OIDC_LABEL = '公司账号';
  assert.equal(oidc.oidcLabel(), '公司账号');
  Object.assign(process.env, saved);
  for (const name of Object.keys(process.env)) if (!(name in saved)) delete process.env[name];
});

test('OIDC:授权码换令牌 → 校验 id_token → 按邮箱映射到已有账号', { skip: unsupported }, async () => {
  configureOidc();
  const config = oidc.oidcConfig();
  const invited = await users.inviteAccount({ identifier: 'sso-user@example.test', role: 'submitter' }, admin);
  users.acceptInvite(invited.token, 'long-enough-passcode');

  const idp = fakeIdp({
    token: () => ({ access_token: 'probe-access', id_token: '__ID_TOKEN__' }),
  });
  oidc.setOidcTransportForTests(idp.transport);

  const started = new URL(oidc.beginAuthorization(config, DISCOVERY, `${APP_URL}/api/oidc/callback`, '/dashboard'));
  assert.equal(started.origin + started.pathname, `${ISSUER}/authorize`);
  assert.equal(started.searchParams.get('response_type'), 'code');
  assert.equal(started.searchParams.get('client_id'), 'probe-client');
  assert.equal(started.searchParams.get('scope'), 'openid email profile');
  assert.equal(started.searchParams.get('code_challenge_method'), 'S256');
  assert.ok(started.searchParams.get('code_challenge'));
  const state = started.searchParams.get('state');
  const nonce = started.searchParams.get('nonce');
  assert.ok(state && nonce);

  const now = Date.now();
  const claims = { iss: ISSUER, aud: 'probe-client', sub: 'idp-1', exp: Math.floor(now / 1000) + 600, nonce, email: 'SSO-User@Example.Test', name: '外部同事' };
  const withToken = fakeIdp({ token: () => ({ access_token: 'probe-access', id_token: idToken(claims) }) });
  oidc.setOidcTransportForTests(withToken.transport);
  const outcome = await oidc.completeAuthorization(config, { code: 'probe-code', state }, `${APP_URL}/api/oidc/callback`);
  assert.equal(outcome.kind, 'session');
  assert.equal(outcome.role, 'submitter', '角色以表上为准,不读 IdP 的组');
  assert.equal(outcome.returnTo, '/dashboard');
  assert.deepEqual(actorOf(outcome.session), { id: `user:${users.accountByIdentifier('sso-user@example.test').id}`, role: 'submitter' });
  assert.equal(users.accountByIdentifier('sso-user@example.test').source, 'invite', '已有账号不被 SSO 改写来源');

  // 换码那一次:PKCE 的 verifier 和 Basic 认证都在。
  const exchange = withToken.requests.find(request => request.url === DISCOVERY.token_endpoint);
  assert.equal(exchange.body.grant_type, 'authorization_code');
  assert.equal(exchange.body.code, 'probe-code');
  assert.equal(exchange.body.redirect_uri, `${APP_URL}/api/oidc/callback`);
  assert.ok(exchange.body.code_verifier, 'PKCE 的 verifier 要发出去');
  assert.ok(!exchange.body.client_secret, 'basic 时口令不在 body 里');
  assert.match(exchange.init.headers.authorization, /^Basic /u);

  // state 一次性:同一枚回调重放不认。
  await assert.rejects(() => oidc.completeAuthorization(config, { code: 'probe-code', state }, `${APP_URL}/api/oidc/callback`), /expired/u);
  oidc.setOidcTransportForTests(null);
});

test('OIDC:未知邮箱按 OIDC_DEFAULT_ROLE 建账号,不配就拒', { skip: unsupported }, async () => {
  const run = async () => {
    const config = oidc.oidcConfig();
    const started = new URL(oidc.beginAuthorization(config, DISCOVERY, `${APP_URL}/api/oidc/callback`, '/'));
    const state = started.searchParams.get('state');
    const nonce = started.searchParams.get('nonce');
    const claims = { iss: ISSUER, aud: 'probe-client', sub: 'idp-2', exp: Math.floor(Date.now() / 1000) + 600, nonce, email: 'newcomer@example.test', name: '新同事' };
    const idp = fakeIdp({ token: () => ({ access_token: 'a', id_token: idToken(claims) }) });
    oidc.setOidcTransportForTests(idp.transport);
    return oidc.completeAuthorization(config, { code: 'c', state }, `${APP_URL}/api/oidc/callback`);
  };

  configureOidc();
  const refused = await run();
  assert.equal(refused.kind, 'refused');
  assert.equal(refused.reason, 'unknown-account', '没配默认角色就不认识的人一律拒');
  assert.equal(users.accountByIdentifier('newcomer@example.test'), null, '拒了就不建行');

  configureOidc({ OIDC_DEFAULT_ROLE: 'no-such-role' });
  assert.equal((await run()).reason, 'unknown-account', '默认角色不在契约里等于没配');

  configureOidc({ OIDC_DEFAULT_ROLE: 'member' });
  const created = await run();
  assert.equal(created.kind, 'session');
  assert.equal(created.role, 'member');
  const account = users.accountByIdentifier('newcomer@example.test');
  assert.equal(account.source, 'oidc');
  assert.equal(account.displayName, '新同事');
  assert.equal(account.email, 'newcomer@example.test');
  assert.equal(account.hasPassword, false, 'SSO 账号没有本地口令');
  assert.equal(users.signInWithAccount('newcomer@example.test', 'anything').kind, 'none', '没有口令的行不在口令这条路上发票');

  // 第二次来的是同一个人,不再建行。
  const again = await run();
  assert.equal(again.kind, 'session');
  assert.equal(users.listAccounts().filter(item => item.identifier === 'newcomer@example.test').length, 1);

  // 停用之后 SSO 也进不来。
  users.setAccountStatus(account.id, 'disabled', admin);
  assert.equal((await run()).reason, 'disabled');
  users.deleteAccount(account.id, admin);
  oidc.setOidcTransportForTests(null);
});

test('OIDC:state / nonce / iss / aud / exp / 签名,每一条都挡得住', { skip: unsupported }, async () => {
  configureOidc({ OIDC_DEFAULT_ROLE: 'member' });
  const config = oidc.oidcConfig();
  const redirect = `${APP_URL}/api/oidc/callback`;
  const start = () => {
    const started = new URL(oidc.beginAuthorization(config, DISCOVERY, redirect, '/'));
    return { state: started.searchParams.get('state'), nonce: started.searchParams.get('nonce') };
  };
  const base = (nonce, extra = {}) => ({
    iss: ISSUER, aud: 'probe-client', sub: 'idp-3', exp: Math.floor(Date.now() / 1000) + 600,
    nonce, email: 'claims@example.test', ...extra,
  });
  const complete = async (query, token) => {
    oidc.setOidcTransportForTests(fakeIdp({ token: () => token }).transport);
    return oidc.completeAuthorization(config, query, redirect);
  };

  // state 认不出来。
  const first = start();
  await assert.rejects(() => complete({ code: 'c', state: 'not-a-state' }, {}), /expired/u);
  await assert.rejects(() => complete({ code: 'c', state: '' }, {}), /expired/u);
  // IdP 自己回了错。
  await assert.rejects(() => complete({ state: first.state, error: 'access_denied' }, {}), /refused/u);
  // 没有 code。
  const second = start();
  await assert.rejects(() => complete({ state: second.state }, {}), /no code/u);

  // nonce 对不上。
  const third = start();
  await assert.rejects(() => complete({ code: 'c', state: third.state }, { id_token: idToken(base('another-nonce')) }), /nonce/u);
  // id_token 干脆不带 nonce —— 我们发了一枚,回来的这张就必须带着它。
  const fourth = start();
  await assert.rejects(() => complete({ code: 'c', state: fourth.state }, { id_token: idToken({ ...base(undefined), nonce: undefined }) }), /nonce/u);
  // issuer 对不上。
  const fifth = start();
  await assert.rejects(() => complete({ code: 'c', state: fifth.state }, { id_token: idToken(base(fifth.nonce, { iss: 'https://evil.example.test' })) }), /issuer/u);
  // aud 对不上。
  const sixth = start();
  await assert.rejects(() => complete({ code: 'c', state: sixth.state }, { id_token: idToken(base(sixth.nonce, { aud: 'another-client' })) }), /audience/u);
  // 过期。
  const seventh = start();
  await assert.rejects(() => complete({ code: 'c', state: seventh.state }, { id_token: idToken(base(seventh.nonce, { exp: Math.floor(Date.now() / 1000) - 3600 })) }), /expired/u);
  // 签名被改过。
  const eighth = start();
  const tampered = idToken(base(eighth.nonce));
  const parts = tampered.split('.');
  const forged = `${parts[0]}.${Buffer.from(JSON.stringify(base(eighth.nonce, { email: 'someone-else@example.test' }))).toString('base64url')}.${parts[2]}`;
  await assert.rejects(() => complete({ code: 'c', state: eighth.state }, { id_token: forged }), /signature/u);
  // 令牌端点自己失败。
  const ninth = start();
  await assert.rejects(() => complete({ code: 'c', state: ninth.state }, { status: 401 }), /Token exchange failed/u);
  // IdP 明说这个邮箱没核实过:邮箱是这里唯一的映射键,不能凭一句没核实的话认领账号。
  const unverified = start();
  const refusedUnverified = await complete({ code: 'c', state: unverified.state },
    { id_token: idToken(base(unverified.nonce, { email_verified: false })) });
  assert.equal(refusedUnverified.kind, 'refused');
  assert.equal(refusedUnverified.reason, 'unverified-email');
  // 没有这个键的照旧收 —— Entra ID 之类根本不发它。
  const silent = start();
  assert.equal((await complete({ code: 'c', state: silent.state }, { id_token: idToken(base(silent.nonce)) })).kind, 'session');
  users.deleteAccount(users.accountByIdentifier('claims@example.test').id, admin);

  // 没有邮箱可映射。
  const tenth = start();
  const outcome = await complete({ code: 'c', state: tenth.state }, { id_token: idToken(base(tenth.nonce, { email: undefined })) });
  assert.equal(outcome.reason, 'no-email');
  assert.equal(users.accountByIdentifier('claims@example.test'), null, '上面每一条都没有建出账号来');
  oidc.setOidcTransportForTests(null);
});

test('OIDC:Express 路由 —— status / start / callback 三条', { skip: unsupported }, async () => {
  configureOidc({ OIDC_DEFAULT_ROLE: 'member' });
  const routes = new Map();
  oidc.registerOidcRoutes({ get: (route, handler) => routes.set(route, handler) });
  assert.deepEqual([...routes.keys()], ['/api/oidc/status', '/api/oidc/start', '/api/oidc/callback']);

  const responseOf = () => {
    const answer = { headers: {}, code: null, location: null, body: null, status(code) { answer.code = code; return answer; },
      json(value) { answer.body = value; return answer; },
      redirect(code, location) { answer.code = code; answer.location = location; },
      setHeader(name, value) { answer.headers[name.toLowerCase()] = value; } };
    return answer;
  };

  const status = responseOf();
  await routes.get('/api/oidc/status')({ headers: {}, query: {} }, status);
  assert.deepEqual(status.body, { enabled: true, label: 'SSO' });

  const idp = fakeIdp();
  oidc.setOidcTransportForTests(idp.transport);
  const start = responseOf();
  await routes.get('/api/oidc/start')({ headers: {}, query: { returnTo: '/tasks' }, protocol: 'https' }, start);
  assert.equal(start.code, 303);
  const authorization = new URL(start.location);
  assert.equal(authorization.searchParams.get('redirect_uri'), `${APP_URL}/api/oidc/callback`);
  const state = authorization.searchParams.get('state');
  const nonce = authorization.searchParams.get('nonce');

  const claims = { iss: ISSUER, aud: 'probe-client', sub: 'idp-route', exp: Math.floor(Date.now() / 1000) + 600, nonce, email: 'route@example.test' };
  oidc.setOidcTransportForTests(fakeIdp({ token: () => ({ id_token: idToken(claims) }) }).transport);
  const callback = responseOf();
  await routes.get('/api/oidc/callback')({ headers: {}, query: { code: 'c', state }, protocol: 'https' }, callback);
  assert.equal(callback.code, 303);
  assert.match(callback.location, /^\/sign-in#session=/u, '开发态把票据交给登录页的 hash');
  const handed = decodeURIComponent(new URLSearchParams(callback.location.split('#')[1]).get('session'));
  assert.ok(actorOf(handed), '交出去的是一张真票');
  assert.equal(new URLSearchParams(callback.location.split('#')[1]).get('returnTo'), '/tasks');

  // 认不出的 state:回登录页,不是 500。
  const failed = responseOf();
  await routes.get('/api/oidc/callback')({ headers: {}, query: { code: 'c', state: 'nope' }, protocol: 'https' }, failed);
  assert.equal(failed.code, 303);
  assert.match(failed.location, /^\/sign-in\?reason=sso-failed/u);

  // 没配 SSO 时两条路都 404。
  configureOidc({ OIDC_ISSUER: null });
  const closed = responseOf();
  await routes.get('/api/oidc/start')({ headers: {}, query: {}, protocol: 'https' }, closed);
  assert.equal(closed.code, 404);
  const closedStatus = responseOf();
  await routes.get('/api/oidc/status')({ headers: {}, query: {} }, closedStatus);
  assert.deepEqual(closedStatus.body, { enabled: false, label: 'SSO' });

  users.deleteAccount(users.accountByIdentifier('route@example.test').id, admin);
  oidc.setOidcTransportForTests(null);
});
