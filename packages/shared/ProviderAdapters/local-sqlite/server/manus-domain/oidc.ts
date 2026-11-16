// 通用 OIDC 登录 —— 授权码 + PKCE + state,不引依赖。
//
// 配置全部来自环境变量:`OIDC_ISSUER`(发现文档在 `<issuer>/.well-known/openid-configuration`)、
// `OIDC_CLIENT_ID`、`OIDC_CLIENT_SECRET`、`OIDC_SCOPES`(默认 `openid email profile`)、
// `OIDC_DEFAULT_ROLE`(第一次登录的人按这个角色建账号;留空 = 不认识的邮箱一律拒绝)、
// `OIDC_LABEL`(登录页按钮上的名字,默认「SSO」)、`OIDC_REDIRECT_URI`(默认
// `<APP_PUBLIC_URL>/api/oidc/callback`)。四个必需项缺一个,`oidcEnabled()` 为 false,登录页不露出口。
//
// 回调按邮箱映射到 `manus_accounts`:有这一行就是这个人(角色以表上为准,不读 IdP 的组);没有就
// 按 `OIDC_DEFAULT_ROLE` 建一行(`source = 'oidc'`)。发的票和口令登录同一种(`eval-session.ts`),
// 所以停用、TOTP、退出都和口令登录一样生效。SAML 不做。
//
// id_token 用 JWKS 验签(RS256 / ES256),校 iss、aud、exp、nonce;IdP 没给 id_token 或验不了时退到
// userinfo 端点(access_token 是刚从 token 端点拿的,那条 TLS 连接本身就是信任的来源)。
import { createHash, createPublicKey, randomBytes, verify as verifySignature, type KeyObject } from 'node:crypto';
import type { Express, Request, Response } from 'express';
import { publicAppUrl } from './value-template-fields';
import { accountByIdentifier, ensureOidcAccount, mintAccountSession } from './users';
import { totpChallengeFor } from './totp';

type Discovery = {
  issuer: string;
  authorization_endpoint: string;
  token_endpoint: string;
  userinfo_endpoint?: string;
  jwks_uri?: string;
  token_endpoint_auth_methods_supported?: string[];
};

export type OidcConfig = {
  issuer: string; clientId: string; clientSecret: string; scopes: string; defaultRole: string; label: string; redirectUri: string | null;
};

export function oidcConfig(env: Record<string, string | undefined> = process.env): OidcConfig | null {
  const issuer = (env.OIDC_ISSUER ?? '').trim().replace(/\/+$/u, '');
  const clientId = (env.OIDC_CLIENT_ID ?? '').trim();
  const clientSecret = (env.OIDC_CLIENT_SECRET ?? '').trim();
  if (!issuer || !clientId || !clientSecret) return null;
  try { new URL(issuer); } catch { return null; }
  const explicit = (env.OIDC_REDIRECT_URI ?? '').trim();
  return {
    issuer, clientId, clientSecret,
    scopes: (env.OIDC_SCOPES ?? '').trim() || 'openid email profile',
    defaultRole: (env.OIDC_DEFAULT_ROLE ?? '').trim(),
    label: (env.OIDC_LABEL ?? '').trim() || 'SSO',
    redirectUri: explicit || (publicAppUrl(env) ? `${publicAppUrl(env)}/api/oidc/callback` : null),
  };
}

export function oidcEnabled(): boolean { return oidcConfig() !== null; }
export function oidcLabel(): string { return oidcConfig()?.label ?? 'SSO'; }

let discoveryCache: { at: number; issuer: string; value: Discovery } | null = null;
let jwksCache: { at: number; uri: string; keys: Record<string, unknown>[] } | null = null;
const CACHE_MS = 10 * 60 * 1000;

type Fetcher = typeof fetch;
let transport: Fetcher = (...args) => fetch(...args);
/** 测试用:换掉网络。 */
export function setOidcTransportForTests(next: Fetcher | null): void { transport = next ?? ((...args) => fetch(...args)); }

async function discover(config: OidcConfig): Promise<Discovery> {
  if (discoveryCache && discoveryCache.issuer === config.issuer && Date.now() - discoveryCache.at < CACHE_MS) return discoveryCache.value;
  const response = await transport(`${config.issuer}/.well-known/openid-configuration`, { headers: { accept: 'application/json' } });
  if (!response.ok) throw new Error(`OIDC discovery failed (${response.status})`);
  const value = await response.json() as Discovery;
  if (!value.authorization_endpoint || !value.token_endpoint) throw new Error('OIDC discovery document is incomplete');
  discoveryCache = { at: Date.now(), issuer: config.issuer, value };
  return value;
}

async function jwks(uri: string): Promise<Record<string, unknown>[]> {
  if (jwksCache && jwksCache.uri === uri && Date.now() - jwksCache.at < CACHE_MS) return jwksCache.keys;
  const response = await transport(uri, { headers: { accept: 'application/json' } });
  if (!response.ok) throw new Error(`JWKS fetch failed (${response.status})`);
  const body = await response.json() as { keys?: Record<string, unknown>[] };
  jwksCache = { at: Date.now(), uri, keys: Array.isArray(body.keys) ? body.keys : [] };
  return jwksCache.keys;
}

// 进行中的授权:state → 校验材料。进程内存,10 分钟过期。
type Pending = { verifier: string; nonce: string; expiresAt: number; returnTo: string };
const pending = new Map<string, Pending>();
const PENDING_TTL_MS = 10 * 60 * 1000;

function base64url(bytes: Buffer): string { return bytes.toString('base64url'); }

export function beginAuthorization(config: OidcConfig, discovery: Discovery, redirectUri: string, returnTo = '/'): string {
  const now = Date.now();
  for (const [state, entry] of pending) if (entry.expiresAt <= now) pending.delete(state);
  const state = base64url(randomBytes(24));
  const verifier = base64url(randomBytes(48));
  const nonce = base64url(randomBytes(16));
  pending.set(state, { verifier, nonce, expiresAt: now + PENDING_TTL_MS, returnTo: returnTo.startsWith('/') && !returnTo.startsWith('//') ? returnTo : '/' });
  const url = new URL(discovery.authorization_endpoint);
  url.searchParams.set('response_type', 'code');
  url.searchParams.set('client_id', config.clientId);
  url.searchParams.set('redirect_uri', redirectUri);
  url.searchParams.set('scope', config.scopes);
  url.searchParams.set('state', state);
  url.searchParams.set('nonce', nonce);
  url.searchParams.set('code_challenge', base64url(createHash('sha256').update(verifier).digest()));
  url.searchParams.set('code_challenge_method', 'S256');
  return url.toString();
}

type Claims = Record<string, unknown>;

function decodeSegment(segment: string): Claims | null {
  try { return JSON.parse(Buffer.from(segment, 'base64url').toString('utf8')) as Claims; } catch { return null; }
}

/** JWKS 验签;认不出的算法或找不到的 key 返回 null(退到 userinfo),签名错误抛错。 */
export async function verifyIdToken(token: string, config: OidcConfig, discovery: Discovery, nonce: string): Promise<Claims | null> {
  const parts = token.split('.');
  if (parts.length !== 3) return null;
  const header = decodeSegment(parts[0]);
  const payload = decodeSegment(parts[1]);
  if (!header || !payload || !discovery.jwks_uri) return null;
  const alg = String(header.alg ?? '');
  const algorithms: Record<string, { name: string | null; dsa?: 'ieee-p1363' }> = { RS256: { name: 'sha256' }, RS384: { name: 'sha384' }, RS512: { name: 'sha512' }, ES256: { name: 'sha256', dsa: 'ieee-p1363' }, ES384: { name: 'sha384', dsa: 'ieee-p1363' } };
  if (!algorithms[alg]) return null;
  const keys = await jwks(discovery.jwks_uri);
  const candidate = keys.find(item => (header.kid === undefined || item.kid === header.kid) && (item.alg === undefined || item.alg === alg));
  if (!candidate) return null;
  let keyObject: KeyObject;
  try { keyObject = createPublicKey({ key: candidate as never, format: 'jwk' }); } catch { return null; }
  const ok = verifySignature(algorithms[alg].name, Buffer.from(`${parts[0]}.${parts[1]}`), { key: keyObject, dsaEncoding: algorithms[alg].dsa }, Buffer.from(parts[2], 'base64url'));
  if (!ok) throw new Error('id_token signature is invalid');
  const audience = Array.isArray(payload.aud) ? payload.aud : [payload.aud];
  if (String(payload.iss ?? '').replace(/\/+$/u, '') !== config.issuer) throw new Error('id_token issuer mismatch');
  if (!audience.includes(config.clientId)) throw new Error('id_token audience mismatch');
  if (typeof payload.exp !== 'number' || payload.exp * 1000 < Date.now() - 60_000) throw new Error('id_token has expired');
  // 发出去的授权请求带了 nonce,回来的这张就必须带着同一个(OIDC Core §3.1.3.7 第 11 条)。
  // 原来写的是「带了才比」—— 一张**不带** nonce 的 id_token 于是全程无阻:它可以是同一个 IdP
  // 发给另一个会话、另一个时刻的令牌,iss / aud / exp / 签名四条它全都合格,而 nonce 正是那条
  // 用来说「这张是回答我这一次请求的」的判据。缺席不是通过。
  if (payload.nonce !== nonce) throw new Error('id_token nonce mismatch');
  return payload;
}

export type OidcOutcome =
  | { kind: 'refused'; reason: 'unknown-account' | 'disabled' | 'no-email' | 'unverified-email' }
  | { kind: 'session'; session: string; role: string; returnTo: string }
  | { kind: 'totp'; challenge: string; role: string; returnTo: string };

/** 回调的全部:换码、取身份、映射账号、发票或发挑战。 */
export async function completeAuthorization(config: OidcConfig, query: { code?: string; state?: string; error?: string }, redirectUri: string): Promise<OidcOutcome> {
  const state = String(query.state ?? '');
  const entry = pending.get(state);
  pending.delete(state);
  if (!entry || entry.expiresAt <= Date.now()) throw new Error('The sign-in request has expired. Start again.');
  if (query.error) throw new Error(`The identity provider refused: ${String(query.error)}`);
  const code = String(query.code ?? '');
  if (!code) throw new Error('The identity provider returned no code');
  const discovery = await discover(config);
  const body = new URLSearchParams({ grant_type: 'authorization_code', code, redirect_uri: redirectUri, client_id: config.clientId, code_verifier: entry.verifier });
  const methods = discovery.token_endpoint_auth_methods_supported ?? ['client_secret_basic'];
  const headers: Record<string, string> = { 'content-type': 'application/x-www-form-urlencoded', accept: 'application/json' };
  if (methods.includes('client_secret_basic') || !methods.includes('client_secret_post')) {
    headers.authorization = `Basic ${Buffer.from(`${encodeURIComponent(config.clientId)}:${encodeURIComponent(config.clientSecret)}`).toString('base64')}`;
  } else {
    body.set('client_secret', config.clientSecret);
  }
  const tokenResponse = await transport(discovery.token_endpoint, { method: 'POST', headers, body: body.toString() });
  if (!tokenResponse.ok) throw new Error(`Token exchange failed (${tokenResponse.status})`);
  const tokens = await tokenResponse.json() as { access_token?: string; id_token?: string };
  let claims: Claims | null = tokens.id_token ? await verifyIdToken(tokens.id_token, config, discovery, entry.nonce) : null;
  if ((!claims || typeof claims.email !== 'string') && tokens.access_token && discovery.userinfo_endpoint) {
    const info = await transport(discovery.userinfo_endpoint, { headers: { authorization: `Bearer ${tokens.access_token}`, accept: 'application/json' } });
    if (info.ok) claims = { ...(claims ?? {}), ...(await info.json() as Claims) };
  }
  const email = typeof claims?.email === 'string' ? claims.email.trim().toLocaleLowerCase('en') : '';
  if (!email) return { kind: 'refused', reason: 'no-email' };
  // 邮箱是这里**唯一**的映射键,所以一个 IdP 说「这个人的邮箱是 boss@…」而没有说「我核实过」
  // 时,那句话不能直接换成 boss 的账号:在允许自助改邮箱的 IdP 上(多租户的那些),这一条就是
  // 一个接管既有管理员账号的路径。明确说了 `false` 的一律拒;整个键都没有的照旧收 —— Entra ID
  // 之类根本不发这个键,按缺席拒等于把这条路关掉。
  if (claims?.email_verified === false || claims?.email_verified === 'false') {
    return { kind: 'refused', reason: 'unverified-email' };
  }
  const displayName = typeof claims?.name === 'string' ? claims.name : typeof claims?.preferred_username === 'string' ? claims.preferred_username : '';
  const account = accountByIdentifier(email) ?? ensureOidcAccount(email, displayName, config.defaultRole);
  if (!account) return { kind: 'refused', reason: 'unknown-account' };
  if (account.status === 'disabled') return { kind: 'refused', reason: 'disabled' };
  const mint = () => mintAccountSession(account);
  const challenge = totpChallengeFor(account.identifier, account.role, mint);
  if (challenge) return { kind: 'totp', challenge, role: account.role, returnTo: entry.returnTo };
  return { kind: 'session', session: mint(), role: account.role, returnTo: entry.returnTo };
}

function redirectUriFor(config: OidcConfig, req: Request): string {
  if (config.redirectUri) return config.redirectUri;
  const proto = String(req.headers['x-forwarded-proto'] ?? req.protocol ?? 'http').split(',')[0].trim();
  const host = String(req.headers['x-forwarded-host'] ?? req.headers.host ?? 'localhost');
  return `${proto}://${host}/api/oidc/callback`;
}

/** 客户端拿票的方式和 `evalSignIn` 一样:生产态 HttpOnly cookie;其它情况走登录页的 hash 交给 `enterWithSession`。 */
function handOver(res: Response, outcome: OidcOutcome): void {
  if (outcome.kind === 'refused') { res.redirect(303, `/sign-in?reason=sso-${outcome.reason}`); return; }
  if (outcome.kind === 'totp') { res.redirect(303, `/sign-in#totp=${encodeURIComponent(outcome.challenge)}&role=${encodeURIComponent(outcome.role)}&returnTo=${encodeURIComponent(outcome.returnTo)}`); return; }
  if (process.env.NODE_ENV === 'production') {
    res.setHeader('Set-Cookie', `manus_eval_session=${encodeURIComponent(outcome.session)}; Path=/; HttpOnly; Secure; SameSite=Lax; Max-Age=43200`);
    res.redirect(303, outcome.returnTo);
    return;
  }
  res.redirect(303, `/sign-in#session=${encodeURIComponent(outcome.session)}&returnTo=${encodeURIComponent(outcome.returnTo)}`);
}

export function registerOidcRoutes(app: Express): void {
  app.get('/api/oidc/status', (_req, res) => {
    const config = oidcConfig();
    res.json({ enabled: config !== null, label: config?.label ?? 'SSO' });
  });
  app.get('/api/oidc/start', async (req, res) => {
    const config = oidcConfig();
    if (!config) { res.status(404).json({ error: 'SSO is not configured' }); return; }
    try {
      const discovery = await discover(config);
      const returnTo = typeof req.query.returnTo === 'string' ? req.query.returnTo : '/';
      res.redirect(303, beginAuthorization(config, discovery, redirectUriFor(config, req), returnTo));
    } catch (error) {
      res.status(502).json({ error: error instanceof Error ? error.message : 'SSO start failed' });
    }
  });
  app.get('/api/oidc/callback', async (req, res) => {
    const config = oidcConfig();
    if (!config) { res.status(404).json({ error: 'SSO is not configured' }); return; }
    try {
      handOver(res, await completeAuthorization(config, req.query as { code?: string; state?: string; error?: string }, redirectUriFor(config, req)));
    } catch (error) {
      res.redirect(303, `/sign-in?reason=sso-failed&detail=${encodeURIComponent(error instanceof Error ? error.message : 'failed')}`);
    }
  });
}

/** 测试用。 */
export function resetOidcForTests(): void { pending.clear(); discoveryCache = null; jwksCache = null; }
