// 「这个请求是谁」—— 一个进程内的持有者,由 `router.ts` 的 `actorFor` 在解析完身份之后写。
//
// local-sqlite 上它只是一次赋值,没有读者:授权在 `repository.ts` 里判完就算数。
// 存在的理由在另一个后端上:`supabase-postgres` 的适配器把这里的身份翻成事务开头的
// `SET LOCAL app.user_id / app.role / app.tenant_id`,让 Postgres 的行级策略按同一个身份
// 再拦一遍(见 `ProviderAdapters/supabase-postgres/server/manus-domain/rls-session.ts`)。
//
// 为什么放在 local-sqlite 而不是只放在那个覆盖层里:`router.ts` 是两个 provider 共用的
// 文件,它 import 的模块必须在**两边**都存在。覆盖层重写这个文件的实现,不重写它的位置 ——
// 这和 `business-rules.ts` 是同一种接缝。
//
// 领域层是同步的,而且这套东西是单连接:一次同步调用跑完之前不会有第二个请求的语句插进来,
// 所以一个模块级的变量足够。这条前提一旦不成立(连接池、异步领域层),这里必须换成
// `AsyncLocalStorage`,而那时 `sessionPreamble` 的每一个调用点都要跟着改。

import type { DomainActor } from './types';

let boundActor: DomainActor | null = null;
let serviceDepth = 0;

/** 解析出来的身份。返回它自己,好让调用点写成一句 `return bindDomainSession(...)`。 */
export function bindDomainSession(actor: DomainActor | null): DomainActor | null {
  boundActor = actor;
  return actor;
}

export function currentDomainSession(): DomainActor | null {
  return boundActor;
}

export function inServiceSession(): boolean {
  return serviceDepth > 0;
}

/**
 * 没有操作者的那种事务:迁移、播种、保留期清扫、outbox 扫描。
 *
 * 嵌套按深度记 —— 播种里面套迁移是真的会发生的,内层退出时把外层也关掉,
 * 会让外层剩下的语句突然被策略拦住。
 */
export function withServiceSession<T>(run: () => T): T {
  serviceDepth += 1;
  try {
    return run();
  } finally {
    serviceDepth -= 1;
  }
}
