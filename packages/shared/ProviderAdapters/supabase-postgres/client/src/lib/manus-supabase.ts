import { createClient } from '@supabase/supabase-js';

// 浏览器直连那一端。
//
// 它拿到的授权和服务端**是同一份**:`.manus/platform-database.sql` 里的策略读
// `public.manus_current_role()`,而这条路径上那个函数读的是 JWT 的 claims
// (`app_role` / `sub` / `app_tenant_id`)。所以这个文件里没有一行授权判断 —— 有的话就是
// 第二份规则,而第二份规则的用途只有在两份不一致的时候被发现。
//
// 发给浏览器的必须是 **anon key**。`SUPABASE_SERVICE_ROLE_KEY` 带 `BYPASSRLS`,
// 发出去等于把整个库交出去;它只在服务端配库时用,而且不经过这个文件。

type ViteEnv = { VITE_SUPABASE_URL?: string; VITE_SUPABASE_ANON_KEY?: string };
const env = (import.meta as unknown as { env?: ViteEnv }).env ?? {};

// 没配就退回同源代理 —— 交付出去但还没接真 Supabase 的那一档,页面照旧起得来。
const supabaseUrl = env.VITE_SUPABASE_URL ?? window.location.origin;
const supabaseAnonKey = env.VITE_SUPABASE_ANON_KEY ?? 'dajgo-baas-proxy';

export const manusSupabase = createClient(supabaseUrl, supabaseAnonKey, {
  auth: { persistSession: true, autoRefreshToken: true, detectSessionInUrl: true },
});

// 读走视图,不走表。
//
// `manus_records_readable` 是同一张表加一层 `security_invoker` 视图:行还是由策略挑的,
// 视图多做的一件事是把这个角色 `readFields` 之外的键从 `data` 里删掉 —— 列级授权 Postgres
// 只对真正的列有,而领域字段全在一个 `jsonb` 里。直接 `from('manus_records')` 读得到的行
// 是一样的,但 `data` 里会带上这个角色不该看见的那几个键。
const READABLE_VIEW = 'manus_records_readable';

export async function listManusRecords(entity: string) {
  return manusSupabase.from(READABLE_VIEW).select('*').eq('entity', entity);
}

export async function getManusRecord(entity: string, id: string) {
  return manusSupabase.from(READABLE_VIEW).select('*').eq('entity', entity).eq('id', id).maybeSingle();
}

export async function createManusRecord(entity: string, id: string, data: Record<string, unknown>) {
  const now = Date.now();
  return manusSupabase
    .from('manus_records')
    .insert({ entity, id, data, version: 1, created_at: now, updated_at: now })
    .select()
    .single();
}

export async function updateManusRecord(
  entity: string,
  id: string,
  data: Record<string, unknown>,
  version: number,
) {
  // `.eq('version', version)` 是乐观锁,和 `repository.ts` 的写路径同一个判据:
  // 匹配 0 行 = 有人先改过,不是「没有这条记录」。
  return manusSupabase
    .from('manus_records')
    .update({ data, version: version + 1, updated_at: Date.now() })
    .eq('entity', entity)
    .eq('id', id)
    .eq('version', version)
    .select()
    .single();
}

export async function deleteManusRecord(entity: string, id: string) {
  return manusSupabase.from('manus_records').delete().eq('entity', entity).eq('id', id);
}
