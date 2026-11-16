import { createHmac, randomBytes, timingSafeEqual } from 'node:crypto';
import type { DomainActor } from './types';

/**
 * 服务端自己发的身份票据 —— 演示身份从「客户端断言」改成「服务端签发」的那一步。
 *
 * 在这个文件存在之前,身份是一个客户端写得出来的字符串:`switchTo` 往 sessionStorage 写
 * `persona-<role>:<role>`,`main.tsx` 原样转成 `x-manus-test-persona`,`router.ts` 只检查
 * 角色在契约里声明过。于是 `evalSignIn` 那道服务端口令校验一点分量都没有 —— 它验完只回一个
 * 角色名,而**同一个角色名任何人都写得出来**。一份交付的车辆控制台被验收这样读到并判为
 * blocker:「从保安会话把 role 改成 admin 刷新,CSV 导入、车辆登记、编辑、删除全部出现,
 * 不需要任何凭据」。口令、登录页、四个预置账号当时都在,而且都是真的;能被绕过的不是它们,
 * 是它们绑定身份的方式。
 *
 * 票据使用 HS256 签名,携带随机 jti,发出去之前先在这里登记。改浏览器里的那个值现在
 * 换不来任何身份:查不到的票据就是没有票据,请求退回默认角色。这不等于产品有了认证 ——
 * 口令仍然是随交付公布的,真实身份仍然是 OAuth —— 但「谁能拿到哪个角色」这个判断从此发生在
 * 服务端,这正是那条评审意见要的东西。
 *
 * 进程内存,不落库:重启即失效是这扇门该有的性质,而 `npm start` 根本不开这扇门
 * (`router.ts` 只在 `MANUS_TEST_PERSONAS=1` 时解析票据,和它从前解析 persona 头一样)。
 */

/** 12 小时:比任何一次评测都长,比一台一直开着的机器短。 */
const TTL_MS = 12 * 60 * 60 * 1000;

/**
 * 上限存在的理由不是内存,是别让一个反复调登录的脚本把这张表变成一个无界结构。到顶时按签发
 * 顺序丢最旧的那张 —— `Map` 的迭代序就是插入序,所以「最旧」不用另外记。
 */
const MAX_SESSIONS = 1_000;

type SessionEntry = {
  actor: DomainActor;
  credential?: EvalCredentialPrincipal;
  issuedAt: number;
  lastActivity: number;
  expiresAt: number;
};

/** Verified by the login provider before minting; never included in client claims. */
export type EvalCredentialPrincipal = {
  provider: 'eval';
  identifier: string;
  version: number;
};

type MintOptions = { now?: number; credential?: EvalCredentialPrincipal };
type ResolveOptions = {
  now?: number;
  idleMs?: number | null;
  actorActive?: (actor: DomainActor) => boolean;
  retainOnIdle?: boolean;
  touch?: boolean;
  currentVersion?: (principal: EvalCredentialPrincipal) => number | null | undefined;
};

const sessions = new Map<string, SessionEntry>();

/**
 * 签名密钥允许部署显式配置;缺省时随进程生成,重启后旧票据失效。
 * JWT 校验与服务端登记表共同决定票据是否有效。
 */
const SIGNING_KEY = process.env.MANUS_SESSION_SECRET || randomBytes(32).toString('base64url');
const JWT_HEADER = Buffer.from(JSON.stringify({ alg: 'HS256', typ: 'JWT' })).toString('base64url');

function signature(value: string): string {
  return createHmac('sha256', SIGNING_KEY).update(value).digest('base64url');
}

function signedTicket(actor: DomainActor, now: number): string {
  const payload = Buffer.from(JSON.stringify({
    sub: actor.id, role: actor.role, aud: 'manus-session',
    iat: Math.floor(now / 1000), exp: Math.floor((now + TTL_MS) / 1000),
    jti: randomBytes(32).toString('base64url'),
  })).toString('base64url');
  const body = `${JWT_HEADER}.${payload}`;
  return `${body}.${signature(body)}`;
}

function signatureValid(ticket: string): boolean {
  const parts = ticket.split('.');
  if (parts.length !== 3 || parts[0] !== JWT_HEADER) return false;
  const expected = Buffer.from(signature(`${parts[0]}.${parts[1]}`));
  const actual = Buffer.from(parts[2]);
  return actual.length === expected.length && timingSafeEqual(actual, expected);
}

function sweep(now: number) {
  for (const [ticket, entry] of sessions) {
    if (entry.expiresAt <= now) sessions.delete(ticket);
  }
}

/**
 * 发一张票,回给客户端存起来的那个字符串。
 *
 * 形如 `<header>.<payload>.<signature>:<role>`。角色跟在冒号后面**不是**给服务端看的 ——
 * 服务端只取冒号前那一段去查表 —— 而是给客户端首帧上色用的:`actor.tsx` 的 `readPersonaRole`
 * 一直是 `split(':')[1]`,导航和角色标签在服务端答复到达之前靠它渲染。把它改成不可信的提示
 * 而不是权限来源,是这次改动的全部要点:它写错了,页面第一帧的标签会错,而请求拿到的权限
 * 不会错。
 */
export function mintEvalSession(actor: DomainActor, options: MintOptions = {}): string {
  let credential: EvalCredentialPrincipal | undefined;
  if (options.credential !== undefined) {
    const value = options.credential;
    if (!value || value.provider !== 'eval' || typeof value.identifier !== 'string'
      || !value.identifier.trim() || !Number.isSafeInteger(value.version) || value.version < 1) {
      throw new Error('Invalid session credential');
    }
    credential = { provider: 'eval', identifier: value.identifier.trim().toLowerCase(), version: value.version };
  }
  const now = options.now ?? Date.now();
  sweep(now);
  while (sessions.size >= MAX_SESSIONS) {
    const oldest = sessions.keys().next();
    if (oldest.done) break;
    sessions.delete(oldest.value);
  }
  const ticket = signedTicket(actor, now);
  sessions.set(ticket, { actor, credential, issuedAt: now, lastActivity: now, expiresAt: now + TTL_MS });
  return `${ticket}:${actor.role}`;
}

/**
 * 查一张票。查不到、过期了、或者根本不是票 —— 三种情况一律 `null`,调用方按「没有身份」处理。
 *
 * 只认冒号前那一段。客户端把角色后缀改成 `admin` 换不来 admin:那一段不参与查表,而票据本身
 * 记着服务端当初决定的角色。
 */
function resolveEntry(raw: string, options: ResolveOptions, locked = false): SessionEntry | null {
  const ticket = raw.split(':')[0];
  if (!signatureValid(ticket)) return null;
  const entry = sessions.get(ticket);
  if (!entry) return null;
  const now = options.now ?? Date.now();
  const idleMs = options.idleMs;
  const idleExpired = typeof idleMs === 'number' && idleMs > 0
    && entry.lastActivity + idleMs <= now;
  const inactive = options.actorActive ? !options.actorActive(entry.actor) : false;
  let staleCredential = false;
  if (entry.credential && options.currentVersion) {
    try {
      const version = options.currentVersion({ ...entry.credential });
      staleCredential = !Number.isSafeInteger(version) || version !== entry.credential.version;
    } catch {
      staleCredential = true;
    }
  }
  if (entry.expiresAt <= now || inactive || staleCredential
    || (!locked && idleExpired && !options.retainOnIdle)) {
    sessions.delete(ticket);
    return null;
  }
  if (locked) return idleExpired ? entry : null;
  if (idleExpired) return null;
  if (options.touch !== false) entry.lastActivity = now;
  return entry;
}

export function resolveEvalSession(raw: string, options: ResolveOptions = {}): DomainActor | null {
  return resolveEntry(raw, options)?.actor ?? null;
}

/** Internal only: obtain a copy of the verified, server-stored credential identity. */
export function resolveEvalCredential(raw: string, options: ResolveOptions = {}): EvalCredentialPrincipal | null {
  const credential = resolveEntry(raw, options)?.credential;
  return credential ? { ...credential } : null;
}

/** A PIN can unlock only an existing, idle-locked primary session within its absolute TTL. */
export function lockedEvalSession(raw: string, options: ResolveOptions): DomainActor | null {
  return resolveEntry(raw, options, true)?.actor ?? null;
}

/** Unlike actor revocation, this does not conflate accounts sharing a role actor. */
export function revokeEvalSessionsForCredential(provider: EvalCredentialPrincipal['provider'], identifier: string): void {
  const normalized = identifier.trim().toLowerCase();
  for (const [ticket, entry] of sessions) {
    if (entry.credential?.provider === provider && entry.credential.identifier === normalized) {
      sessions.delete(ticket);
    }
  }
}

export function revokeEvalSessionsForActor(actorId: string): void {
  for (const [ticket, entry] of sessions) if (entry.actor.id === actorId) sessions.delete(ticket);
}

/** 作废一个账号持有的全部票据。账号停用或删除后,旧浏览器不能继续重放其中任何一张。 */
export function revokeEvalSessionsForSubject(entity: string, id: string): void {
  for (const [ticket, entry] of sessions) {
    if (entry.actor.subjectEntity === entity && entry.actor.subjectId === id) {
      sessions.delete(ticket);
    }
  }
}

/**
 * 作废一张票。退出登录靠的就是这一句 —— 没有它,「退出」只是把浏览器里那串字符删掉,
 * 而那串字符仍然是一张服务端认得的票:任何人把它贴回 `x-manus-test-persona` 就又进来了。
 *
 * 一份交付的产品被验收记成「缺少可见、可验证的退出登录流程」。「可验证」是这一句的意思:
 * 退出之后重放同一张票,服务端答的是「查不到」,和从来没发过一样。
 *
 * 认不认得出这张票都返回,不报错:退出登录不该因为票已经过期而失败,那两种情况对使用者来说
 * 是同一件事。
 */
export function revokeEvalSession(raw: string): void {
  sessions.delete(raw.split(':')[0]);
}

/** 测试用:让每个用例从一张空表开始,而不是从上一个用例发的票开始。 */
export function resetEvalSessions() {
  sessions.clear();
}

/** Recovery hints never authenticate a request. Only a locally signed ticket can
 * identify this login channel after revocation; idle PIN tickets remain intact.
 */
export function evalSessionRecovery(raw: string | undefined, options: ResolveOptions = {}): {mode: 'local'; state: 'active' | 'locked' | 'expired'} | null {
  if (!raw || !signatureValid(raw.split(':')[0])) return null;
  if (resolveEvalSession(raw, {...options, touch: false})) return {mode:'local', state:'active'};
  if (options.retainOnIdle && lockedEvalSession(raw, options)) return {mode:'local', state:'locked'};
  return {mode:'local', state:'expired'};
}
