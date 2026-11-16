// 把请求的身份交给数据库 —— 「完整 RLS」两端里的库那一端。
//
// `.manus/platform-database.sql` 里每一条策略读的都是 `public.manus_current_role()` /
// `manus_current_user_id()` / `manus_current_tenant_id()`,而那三个函数先看
// `current_setting('app.role' | 'app.user_id' | 'app.tenant_id')`。这个文件是把
// `DomainActor` 变成那三句 `SET LOCAL` 的地方,也是唯一的一处。
//
// 为什么不能省:不设这三个 GUC 的连接,`manus_current_role()` 返回契约的 `defaultRole`,
// 于是每一个服务端请求都以默认角色的身份读库 —— 一个管理员会看不见自己该看见的行,
// 而一个默认角色恰好宽的产品会把所有行发给所有人。两种都不报错。
//
// 纯的那一半(`sessionAssignments` / `tenantIdentity`)不碰任何驱动,所以
// `new-sKills/tests/adapter-supabase-rls.test.mjs` 可以直接 import 它,并且把它算出来的
// 租户标识和真库里 `public.manus_tenant_identity()` 算出来的逐个对上 —— 两边算得不一样时,
// 一个租户会在服务端读得到、在库里读不到,而这正是这套东西修过一次的缺陷。

import type { DomainActor } from './types';

/** 服务端会话在库里的三个读数,加上两个可选的主体引用。 */
export type SessionAssignment = { setting: string; value: string };

/**
 * `demoTenantIdentity` 的这一份拷贝。
 *
 * 为什么要拷:`actor-subject.ts` 是 local-sqlite 适配器的文件,而这个适配器是叠在它上面的
 * 覆盖层 —— 叠加顺序保证它在,但一个 provider 目录反向 import 另一个 provider 的内部模块,
 * 会让「只覆盖真正不同的文件」这条规则失效(那边改名字,这边在运行时才炸)。
 * 三份实现(这里、`actor-subject.ts`、SQL 里的 `manus_tenant_identity`)由那个测试里的
 * 同一张用例表钉在一起。
 */
export function tenantIdentity(value: unknown): string | null {
  if (typeof value !== 'string' || !value.trim()) return null;
  const tenant = value.trim();
  if (/^[A-Za-z0-9._-]+$/u.test(tenant)) return tenant;
  let hash = 2166136261;
  for (const character of tenant) {
    hash ^= character.codePointAt(0) ?? 0;
    hash = Math.imul(hash, 16777619);
  }
  return `demo-tenant-${(hash >>> 0).toString(36)}`;
}

/**
 * 这个身份在库里的读数。
 *
 * 空值**不发** —— `set local app.tenant_id = ''` 和「没有租户」不是一回事:
 * `manus_session_text` 把空串读成 null,但一条 `nullif` 之外的策略会拿空串去比,
 * 于是一个没有租户的身份匹配上所有 `tenant_id` 为空串的行。少发一句比多发一句安全。
 */
export function sessionAssignments(actor: DomainActor | null | undefined): SessionAssignment[] {
  const assignments: SessionAssignment[] = [];
  const push = (setting: string, value: unknown) => {
    if (typeof value !== 'string' || value === '') return;
    assignments.push({ setting, value });
  };
  push('app.role', actor?.role);
  push('app.user_id', actor?.id);
  // 租户先归一化再进库。行上的 `tenant_id` 是服务端盖的、已经归一化过的那一份,
  // 而 `actor.tenantId` 可能还是员工行上那一列的原值(一家旅行社的全称)。
  push('app.tenant_id', tenantIdentity(actor?.tenantId) ?? undefined);
  push('app.subject_id', actor?.subjectId);
  push('app.subject_identity', actor?.subjectIdentity);
  return assignments;
}

function quote(value: string): string {
  return `'${value.replaceAll("'", "''")}'`;
}

/**
 * 事务开头那几句。`local` 为真时用 `SET LOCAL`(事务结束自动还原),
 * 为假时用 `SET`(连接级,给那些不开显式事务的单句读用)。
 *
 * `set_config(name, value, is_local)` 而不是 `SET LOCAL <name> = <literal>`:后者的名字
 * 不能参数化,而这三个名字是固定的没错 —— 用函数形式是因为它是一句普通的 `select`,
 * 可以和别的语句拼在同一次往返里,而 `SET` 不行。
 */
export function sessionSql(actor: DomainActor | null | undefined, local = true): string {
  const assignments = sessionAssignments(actor);
  if (assignments.length === 0) return '';
  const parts = assignments
    .map(entry => `set_config(${quote(entry.setting)}, ${quote(entry.value)}, ${local ? 'true' : 'false'})`)
    .join(', ');
  return `select ${parts};`;
}

/**
 * 没有操作者的事务:迁移、播种、保留期清扫、审计扫描。
 *
 * 这不是「服务端的后门」。领域请求上写的是 `app.role = <契约角色>`,库照样按那个角色拦;
 * `app.service` 只在这几种事务里打开,而且 PostgREST 写不了 `app.*`,所以一个
 * `supabase-js` 客户端拿什么 JWT 都进不来这一档。
 */
export function serviceSessionSql(local = true): string {
  return `select set_config('app.service', 'on', ${local ? 'true' : 'false'});`;
}

/** 反过来:关掉服务态,并清掉身份。连接级 `SET` 时才需要,`SET LOCAL` 由 COMMIT 还原。 */
export function clearSessionSql(): string {
  return [
    'app.role', 'app.user_id', 'app.tenant_id', 'app.subject_id', 'app.subject_identity', 'app.service',
  ].map(name => `select set_config('${name}', '', false);`).join('\n');
}

// ---------------------------------------------------------------------------------------

/**
 * 这次要发给库的那几句。持有者在 `./domain-session`(它 import 这里,这里不 import 它 ——
 * 一个环会让「谁先初始化」变成加载顺序的函数)。
 *
 * **没有身份 = 服务态。** 判据不是「宽松一点」,是「这条路径不是一个请求」:迁移、播种、
 * 启动自检都在任何请求到达之前跑,而那时候没有身份,策略会拿契约的 `defaultRole` 去比 ——
 * 播种于是只种得进默认角色看得见的那些行,而且不报错。
 *
 * 代价写在这里,好让它是被选的而不是被忽略的:任何一条**绕过 `actorFor`** 到达数据库的
 * 请求路径,在库这一侧拿到的是服务态。服务端那一侧照旧由 `repository.ts` 拦(授权判断在
 * 那儿,不在这儿),所以这是「第二道锁没上」,不是「门开着」。要让它也上锁,该做的是让
 * 那条路径去调 `actorFor`,不是在这里改判据。
 */
export function sessionPreamble(
  options: { actor?: DomainActor | null; service?: boolean; local?: boolean } = {},
): string {
  const local = options.local ?? true;
  if (options.service === true) return serviceSessionSql(local);
  const actor = options.actor ?? null;
  if (actor === null) return serviceSessionSql(local);
  return sessionSql(actor, local);
}
