// identity 工作流的 tRPC 过程:用户管理(users*)、本人安全设置与登录第二步(security*)。
// `router.ts` 把 `ProcedureKit` 递进来,把返回的这一组 `...` 进 `manusDomain`。
import { TRPCError } from '@trpc/server';
import { z } from 'zod';
import type { AnyTRPCMutationProcedure, AnyTRPCQueryProcedure } from '@trpc/server';
import type { ProcedureKit } from './administration';
import { isAdministrator, roleOptions } from './administration';
import { domainPlan } from './plan';
import { resolveEvalCredential } from './eval-session';
import { signInAttemptKey, signInRateLimiter } from './sign-in-rate-limit';
import {
  acceptInvite, accountById, deleteAccount, inviteAccount, listAccounts, mintAccountSession, peekInvite,
  resetAccountPassword, setAccountRole, setAccountStatus, usersCount, changeAccountPassword, accountByIdentifier,
  recordAccountSecurityEvent,
} from './users';
import {
  beginTotpEnrollment, completeTotpChallenge, confirmTotpEnrollment, disableTotp, totpStatus, verifyTotpOrRecovery,
} from './totp';
import { oidcConfig } from './oidc';

type RequestLike = { headers: Record<string, string | string[] | undefined>; socket?: { remoteAddress?: string } };
type CtxLike = { req: RequestLike; res: { setHeader(name: string, value: string): void }; user: unknown };

/** 和 `router.ts` 的 `evalSessionValue` 同一条读法:开发态显式请求头优先,生产态 cookie 优先。 */
function sessionValue(req: RequestLike): string | undefined {
  const rawHeader = req.headers['x-manus-test-persona'];
  const explicit = Array.isArray(rawHeader) ? rawHeader[0] : rawHeader;
  if (process.env.NODE_ENV !== 'production' && explicit) return explicit;
  const authorization = req.headers.authorization;
  const bearer = /^Bearer\s+(\S+)$/iu.exec(Array.isArray(authorization) ? authorization[0] : authorization ?? '')?.[1];
  const cookieHeader = req.headers.cookie;
  const cookieText = Array.isArray(cookieHeader) ? cookieHeader.join(';') : String(cookieHeader ?? '');
  const cookie = cookieText.split(';').map(part => part.trim()).find(part => part.startsWith('manus_eval_session='))?.slice('manus_eval_session='.length);
  const decoded = () => { try { return decodeURIComponent(cookie as string); } catch { return undefined; } };
  if (process.env.NODE_ENV === 'production' && cookie !== undefined) return decoded();
  return bearer ?? explicit ?? (cookie === undefined ? undefined : decoded());
}

/** 当前请求登录用的标识(口令/SSO 登录的票据上带着);OAuth 或 persona 身份没有。 */
export function sessionIdentifierOf(req: RequestLike): string | null {
  const raw = sessionValue(req);
  const credential = raw ? resolveEvalCredential(raw, { touch: false }) : null;
  return credential?.identifier ?? null;
}

function failure(error: unknown, fallback: string, code: 'BAD_REQUEST' | 'UNAUTHORIZED' | 'FORBIDDEN' = 'BAD_REQUEST'): TRPCError {
  return new TRPCError({ code, message: error instanceof Error ? error.message : fallback });
}

function setSessionCookie(ctx: CtxLike, session: string): string {
  if (process.env.NODE_ENV === 'production') {
    ctx.res.setHeader('Set-Cookie', `manus_eval_session=${encodeURIComponent(session)}; Path=/; HttpOnly; Secure; SameSite=Lax; Max-Age=43200`);
    return '';
  }
  return session;
}

// 返回类型逐条写出来,不是 `Record<string, unknown>`:router.ts 把这张表 `...` 进 `manusDomain`,
// 而 `unknown` 的值在 `AppRouter` 里不是过程 —— 客户端 `trpc.manusDomain.<name>.useQuery` 会答
// 「不存在这个属性」。类型在编译期就被剥掉,运行时一个字节都不变。
export type UsersProcedures = {
  usersStatus: AnyTRPCQueryProcedure;
  usersList: AnyTRPCQueryProcedure;
  usersInvite: AnyTRPCMutationProcedure;
  usersSetStatus: AnyTRPCMutationProcedure;
  usersSetRole: AnyTRPCMutationProcedure;
  usersResetPassword: AnyTRPCMutationProcedure;
  usersDelete: AnyTRPCMutationProcedure;
  usersTotpDisable: AnyTRPCMutationProcedure;
  usersInvitePeek: AnyTRPCQueryProcedure;
  usersInviteAccept: AnyTRPCMutationProcedure;
  usersSsoStatus: AnyTRPCQueryProcedure;
  usersChangeOwnPassword: AnyTRPCMutationProcedure;
  securityStatus: AnyTRPCQueryProcedure;
  securityTotpBegin: AnyTRPCMutationProcedure;
  securityTotpConfirm: AnyTRPCMutationProcedure;
  securityTotpDisable: AnyTRPCMutationProcedure;
  securityTotpVerify: AnyTRPCMutationProcedure;
};

export function usersProcedures(kit: ProcedureKit): UsersProcedures {
  const { businessProcedure, publicProcedure, requireAdministrator, requireSignedIn } = kit;
  const productName = () => String((domainPlan as { name?: string }).name ?? 'App');
  const sso = () => { const config = oidcConfig(); return { enabled: config !== null, label: config?.label ?? 'SSO' }; };

  return {
    /** 管理页开不开、有哪些角色可选、SSO 配没配。非管理员也能问(答案里 `administrator: false`)。 */
    usersStatus: businessProcedure.query(({ ctx }: { ctx: CtxLike }) => {
      const actor = requireSignedIn(ctx);
      const administrator = isAdministrator(actor);
      return { administrator, roles: roleOptions(), sso: sso(), count: administrator ? usersCount() : null, identifier: sessionIdentifierOf(ctx.req) };
    }),
    usersList: businessProcedure.query(({ ctx }: { ctx: CtxLike }) => {
      requireAdministrator(ctx, 'accounts');
      return listAccounts();
    }),
    usersInvite: businessProcedure.input(z.object({
      identifier: z.string().trim().min(1).max(200),
      email: z.string().trim().max(200).optional(),
      displayName: z.string().trim().max(200).optional(),
      role: z.string().min(1).max(100),
    })).mutation(async ({ ctx, input }: { ctx: CtxLike; input: { identifier: string; email?: string; displayName?: string; role: string } }) => {
      const actor = requireAdministrator(ctx, 'accounts');
      try {
        const result = await inviteAccount(input, actor);
        return { account: result.account, link: result.link, expiresAt: result.expiresAt, emailQueued: result.outboxId !== null, outboxId: result.outboxId };
      } catch (error) { throw failure(error, 'Invitation failed'); }
    }),
    usersSetStatus: businessProcedure.input(z.object({ id: z.string().min(1).max(100), status: z.enum(['active', 'disabled']) }))
      .mutation(({ ctx, input }: { ctx: CtxLike; input: { id: string; status: 'active' | 'disabled' } }) => {
        const actor = requireAdministrator(ctx, 'accounts');
        try { return setAccountStatus(input.id, input.status, actor); } catch (error) { throw failure(error, 'Status change failed'); }
      }),
    usersSetRole: businessProcedure.input(z.object({ id: z.string().min(1).max(100), role: z.string().min(1).max(100) }))
      .mutation(({ ctx, input }: { ctx: CtxLike; input: { id: string; role: string } }) => {
        const actor = requireAdministrator(ctx, 'accounts');
        try { return setAccountRole(input.id, input.role, actor); } catch (error) { throw failure(error, 'Role change failed'); }
      }),
    usersResetPassword: businessProcedure.input(z.object({ id: z.string().min(1).max(100) }))
      .mutation(({ ctx, input }: { ctx: CtxLike; input: { id: string } }) => {
        const actor = requireAdministrator(ctx, 'accounts');
        try { return resetAccountPassword(input.id, actor); } catch (error) { throw failure(error, 'Password reset failed'); }
      }),
    /** 删除账号:行、邀请、二次验证一起走,旧票据立刻作废。停用是留人,删除是让出标识。 */
    usersDelete: businessProcedure.input(z.object({ id: z.string().min(1).max(100) }))
      .mutation(({ ctx, input }: { ctx: CtxLike; input: { id: string } }) => {
        const actor = requireAdministrator(ctx, 'accounts');
        try { return deleteAccount(input.id, actor); } catch (error) { throw failure(error, 'Delete failed'); }
      }),
    /** 管理员为某账号解除二次验证(换了手机的人)。 */
    usersTotpDisable: businessProcedure.input(z.object({ id: z.string().min(1).max(100) }))
      .mutation(({ ctx, input }: { ctx: CtxLike; input: { id: string } }) => {
        const actor = requireAdministrator(ctx, 'accounts');
        const account = accountById(input.id);
        if (!account) throw new TRPCError({ code: 'NOT_FOUND', message: 'Account not found' });
        disableTotp(account.identifier);
        recordAccountSecurityEvent(actor, account.identifier, 'totp_disabled_by_administrator');
        return { ok: true };
      }),
    /** 接受邀请页:令牌还认不认。公开 —— 拿着链接的人还没有身份。 */
    usersInvitePeek: publicProcedure.input(z.object({ token: z.string().min(1).max(200) }))
      .query(({ input }: { input: { token: string } }) => {
        const invite = peekInvite(input.token);
        return invite ? { valid: true as const, identifier: invite.identifier, displayName: invite.displayName, expiresAt: invite.expiresAt, product: productName() } : { valid: false as const, product: productName() };
      }),
    usersInviteAccept: publicProcedure.input(z.object({ token: z.string().min(1).max(200), password: z.string().min(8).max(200) }))
      .mutation(({ ctx, input }: { ctx: CtxLike; input: { token: string; password: string } }) => {
        const key = signInAttemptKey('invite', ctx.req.socket?.remoteAddress ?? '');
        if (!signInRateLimiter.allowed(key)) throw new TRPCError({ code: 'TOO_MANY_REQUESTS', message: 'Try again later' });
        let account;
        try { account = acceptInvite(input.token, input.password); }
        catch (error) { signInRateLimiter.failed(key); throw failure(error, 'This invitation is no longer valid'); }
        signInRateLimiter.succeeded(key);
        return { role: account.role, session: setSessionCookie(ctx, mintAccountSession(account)) };
      }),
    usersSsoStatus: publicProcedure.query(() => sso()),
    /** 本人改口令(这张表上有口令的账号;评测账号在重置过口令之后也走这里)。 */
    usersChangeOwnPassword: businessProcedure.input(z.object({ currentPassword: z.string().min(1).max(200), newPassword: z.string().min(8).max(200) }))
      .mutation(({ ctx, input }: { ctx: CtxLike; input: { currentPassword: string; newPassword: string } }) => {
        requireSignedIn(ctx);
        const identifier = sessionIdentifierOf(ctx.req);
        if (!identifier || !accountByIdentifier(identifier)?.hasPassword) throw new TRPCError({ code: 'FORBIDDEN', message: 'Password changes are unavailable for this sign-in method' });
        try { changeAccountPassword(identifier, input.currentPassword, input.newPassword); } catch (error) { throw failure(error, 'Password change failed'); }
        ctx.res.setHeader('Set-Cookie', 'manus_eval_session=; Path=/; HttpOnly; Secure; SameSite=Lax; Max-Age=0');
        return { ok: true };
      }),

    // ── 本人的安全设置 ──────────────────────────────────────────────────────────
    securityStatus: businessProcedure.query(({ ctx }: { ctx: CtxLike }) => {
      requireSignedIn(ctx);
      const identifier = sessionIdentifierOf(ctx.req);
      const status = identifier ? totpStatus(identifier) : { enabled: false, pending: false, recoveryRemaining: 0, confirmedAt: null };
      return { identifier, canEnable: identifier !== null, canChangePassword: Boolean(identifier && accountByIdentifier(identifier)?.hasPassword), totp: status };
    }),
    securityTotpBegin: businessProcedure.mutation(({ ctx }: { ctx: CtxLike }) => {
      requireSignedIn(ctx);
      const identifier = sessionIdentifierOf(ctx.req);
      if (!identifier) throw new TRPCError({ code: 'FORBIDDEN', message: 'Two-factor authentication needs a password or SSO sign-in' });
      try { return beginTotpEnrollment(identifier, productName()); } catch (error) { throw failure(error, 'Enrollment failed'); }
    }),
    securityTotpConfirm: businessProcedure.input(z.object({ code: z.string().trim().min(6).max(8) }))
      .mutation(({ ctx, input }: { ctx: CtxLike; input: { code: string } }) => {
        requireSignedIn(ctx);
        const identifier = sessionIdentifierOf(ctx.req);
        if (!identifier) throw new TRPCError({ code: 'FORBIDDEN', message: 'Two-factor authentication needs a password or SSO sign-in' });
        try {
          const confirmed = confirmTotpEnrollment(identifier, input.code);
          recordAccountSecurityEvent({ id: `user:${identifier}`, role: '' }, identifier, 'totp_enabled');
          return confirmed;
        } catch (error) { throw failure(error, 'The verification code does not match'); }
      }),
    /** 本人解除:要一枚当前有效的验证码或恢复码。 */
    securityTotpDisable: businessProcedure.input(z.object({ code: z.string().trim().min(6).max(12) }))
      .mutation(({ ctx, input }: { ctx: CtxLike; input: { code: string } }) => {
        requireSignedIn(ctx);
        const identifier = sessionIdentifierOf(ctx.req);
        if (!identifier || !verifyTotpOrRecovery(identifier, input.code)) throw new TRPCError({ code: 'BAD_REQUEST', message: 'The verification code does not match' });
        disableTotp(identifier);
        recordAccountSecurityEvent({ id: `user:${identifier}`, role: '' }, identifier, 'totp_disabled');
        return { ok: true };
      }),
    /** 登录第二步:`evalSignIn` 回了 `totpChallenge` 之后,拿验证码或恢复码来换票。公开 —— 此刻还没有身份。 */
    securityTotpVerify: publicProcedure.input(z.object({ challenge: z.string().min(1).max(200), code: z.string().trim().min(6).max(12) }))
      .mutation(({ ctx, input }: { ctx: CtxLike; input: { challenge: string; code: string } }) => {
        const key = signInAttemptKey(`totp:${input.challenge.slice(0, 16)}`, ctx.req.socket?.remoteAddress ?? '');
        if (!signInRateLimiter.allowed(key)) throw new TRPCError({ code: 'TOO_MANY_REQUESTS', message: 'Try again later' });
        try {
          const result = completeTotpChallenge(input.challenge, input.code);
          signInRateLimiter.succeeded(key);
          return { role: result.role, session: setSessionCookie(ctx, result.session), used: result.used };
        } catch (error) {
          signInRateLimiter.failed(key);
          throw failure(error, 'The verification code does not match', 'UNAUTHORIZED');
        }
      }),
  };
}
