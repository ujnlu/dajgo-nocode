// 「这条连接会不会跳过策略」。
//
// 连接参数本身由 `sql-bridge.ts` 的 `resolveConnectionConfig` 读(`DATABASE_URL`,或者
// `PGHOST` 那一套),这里不重来一遍。这个文件只回答那一个问题,而它是这一整套东西唯一
// 会被**静默**架空的地方:
//
// Postgres 对 superuser、对持有 `BYPASSRLS` 的角色、以及对表的 owner **直接跳过所有策略**。
// 不是拒绝,不是警告 —— 跳过。所以一份把 `DATABASE_URL` 指向 Supabase 那个 `postgres`
// 用户的部署,RLS 全开、32 张表 `force row level security`、几十条策略全在库里,而一条都
// 不生效。表现出来是「权限好像没配」,而没有任何人会想到去看连接角色。
//
// `platform-database.sql` 为此建了一个 `manus_server` 角色:能读写这些表,不是 superuser,
// 不是 owner。服务端应该连它。

/** 供给客户端那一半的环境变量名 —— 交付说明与 `nocode verify` 读它,不要在别处再抄一份。 */
export const SUPABASE_ENVIRONMENT = {
  /** 服务端直连,postgres://。 */
  databaseUrl: 'DATABASE_URL',
  /** 浏览器端 `supabase-js`。发出去的必须是 anon key。 */
  url: 'SUPABASE_URL',
  anonKey: 'SUPABASE_ANON_KEY',
  /** 配库用。带 BYPASSRLS,**不要**发给浏览器。 */
  serviceRoleKey: 'SUPABASE_SERVICE_ROLE_KEY',
  /** Vite 在构建期注入到客户端的那两个。 */
  clientUrl: 'VITE_SUPABASE_URL',
  clientAnonKey: 'VITE_SUPABASE_ANON_KEY',
} as const;

export const RLS_BYPASS_PROBE_SQL = `select
  current_user as current_role,
  (select rolsuper from pg_roles where rolname = current_user) as rolsuper,
  (select rolbypassrls from pg_roles where rolname = current_user) as rolbypassrls,
  exists (
    select 1 from pg_class c join pg_namespace n on n.oid = c.relnamespace
    where n.nspname = 'public' and c.relname = 'manus_records' and c.relowner = current_user::regrole
  ) as owns_domain_table`;

export type RlsEnforcementProbe = {
  rolsuper?: boolean;
  rolbypassrls?: boolean;
  owns_domain_table?: boolean;
  current_role?: string;
};

/**
 * 一句话,或者 null。
 *
 * 不抛:一个已经在跑的产品不该因为一句自检起不来,而且这个判断只影响**第二道**锁 ——
 * 服务端那一侧的 `repository.ts` 照旧在拦。但这句话必须出现在日志里,否则「完整 RLS」
 * 这四个字在这份部署上是假的,而没有任何证据说得出来。
 */
export function rlsBypassWarning(probe: RlsEnforcementProbe): string | null {
  const reasons: string[] = [];
  if (probe.rolsuper) reasons.push('is a superuser');
  if (probe.rolbypassrls) reasons.push('holds BYPASSRLS');
  if (probe.owns_domain_table) reasons.push('owns public.manus_records');
  if (reasons.length === 0) return null;
  return `MANUS_RLS_NOT_ENFORCED: ${SUPABASE_ENVIRONMENT.databaseUrl} connects as `
    + `${probe.current_role ?? 'an unknown role'}, which ${reasons.join(' and ')}. `
    + 'Postgres therefore skips every policy compiled from the contract, and the database '
    + 'enforces nothing on its own. Point DATABASE_URL at the `manus_server` role that '
    + '.manus/platform-database.sql creates.';
}
