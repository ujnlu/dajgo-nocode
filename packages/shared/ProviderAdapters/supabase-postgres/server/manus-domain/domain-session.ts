// `domain-session.ts` 的 Postgres 版 —— 覆盖 local-sqlite 里那个只记不发的持有者。
//
// 那一份记下「这个请求是谁」;这一份多做一件事:把它写进连接。写完之后,
// `.manus/platform-database.sql` 里每一条策略读到的 `public.manus_current_role()` /
// `manus_current_user_id()` / `manus_current_tenant_id()` 就是这个请求的身份,库于是按
// 契约里的授权把服务端已经判过的那件事**再判一遍**。
//
// 覆盖这个文件而不是 `database.ts`:后者是那条同步桥(worker + Atomics.wait)的入口,
// 它已经把 SQLite 方言翻成 Postgres 方言、把 `pg` 关在 worker 里,那些都不该在这里重来一遍。
// 这一层要的只是「在语句之前多发一句 set_config」,而 `router.ts` 的 `actorFor` 是身份的唯一
// 入口 —— 接缝正好在这里。
//
// ## 为什么用连接级 `SET` 而不是 `SET LOCAL`
//
// `SET LOCAL` 只在事务里有意义,事务外面是一句 warning 加什么都不做。而领域层的绝大多数
// 读(`domainRepository.list` / `get` / `rows`)不开事务:一句 `SELECT`,`pg` 自己包一个
// 隐式事务,而那个事务里没有身份。策略于是拿契约的 `defaultRole` 去比 —— 一个只该看见
// 自己那几行的角色会看见默认角色能看见的全部行,并且不报错。
//
// 连接级的值活到下一次绑定为止,而绑定发生在每个过程的第一步,所以「上一个请求的身份
// 漏到下一个请求」需要一条不经过 `actorFor` 的数据库路径 —— 那种路径拿到的是服务态
// (见 `rls-session.ts` 的 `sessionPreamble`),不是别人的身份。
//
// 前提是**一条连接**:`sql-bridge.ts` 起一个 worker、worker 里一个 `pg.Client`。连接池会让
// 这套东西整个失效(身份设在 A 连接上,语句跑在 B 连接上),所以那个前提在两边都写了下来。

import { domainDatabase } from './database';
import { RLS_BYPASS_PROBE_SQL, rlsBypassWarning } from './postgres-connection';
import { clearSessionSql, sessionPreamble } from './rls-session';
import type { DomainActor } from './types';

let boundActor: DomainActor | null = null;
let serviceDepth = 0;
let applied: string | null = null;
let probed = false;

/**
 * 「这条连接会不会跳过策略」—— 问一次,答案进日志。
 *
 * Postgres 对 superuser、`BYPASSRLS` 和表的 owner **直接跳过所有策略**,不报错。
 * 一份把 `DATABASE_URL` 指向 Supabase 的 `postgres` 用户的部署,RLS 全开、策略全在、
 * 一条都不生效,而验收时看到的现象是「权限好像没生效」——那时没有人会想到是连接角色。
 * 所以在第一次写身份的时候问一句,把它变成一行日志而不是一次事故。
 */
function probeEnforcementOnce(): void {
  if (probed) return;
  probed = true;
  try {
    const row = domainDatabase.prepare(RLS_BYPASS_PROBE_SQL).get() as Record<string, unknown> | undefined;
    const warning = rlsBypassWarning({
      rolsuper: row?.rolsuper === true || row?.rolsuper === 1,
      rolbypassrls: row?.rolbypassrls === true || row?.rolbypassrls === 1,
      owns_domain_table: row?.owns_domain_table === true || row?.owns_domain_table === 1,
      current_role: typeof row?.current_role === 'string' ? row.current_role : undefined,
    });
    if (warning) console.warn(warning);
  } catch (error) {
    // 自检失败不该拦住产品。表还没建(第一次启动、`db:push` 还没跑)就是这一档。
    console.warn(`MANUS_RLS_PROBE_FAILED: ${(error as Error)?.message ?? String(error)}`);
  }
}

/** 把当前身份写进连接。同一份读数不重发 —— 一个请求里几十次读只值一次往返。 */
function pushSession(): void {
  const preamble = sessionPreamble({ actor: boundActor, service: serviceDepth > 0, local: false });
  if (preamble === applied) return;
  probeEnforcementOnce();
  // 先清干净再写:上一个身份带过 `app.subject_id` 而这一个没有时,不清会把它留给下一个人。
  domainDatabase.exec(clearSessionSql());
  if (preamble !== '') domainDatabase.exec(preamble);
  applied = preamble;
}

export function bindDomainSession(actor: DomainActor | null): DomainActor | null {
  boundActor = actor;
  pushSession();
  return actor;
}

export function currentDomainSession(): DomainActor | null {
  return boundActor;
}

export function inServiceSession(): boolean {
  return serviceDepth > 0;
}

export function withServiceSession<T>(run: () => T): T {
  serviceDepth += 1;
  pushSession();
  try {
    return run();
  } finally {
    serviceDepth -= 1;
    pushSession();
  }
}
