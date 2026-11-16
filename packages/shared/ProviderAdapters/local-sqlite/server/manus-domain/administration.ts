// 产品级管理能力共用的两样东西:「谁是管理员」和「特性路由拿到的过程工具包」。
//
// 管理员 = 契约里 `access: '*'` 的角色。用户管理、API key、Webhook、审计导出、配额这些都是
// 产品级配置,和 MCP 服务器一样收在同一个人手里(`router.ts` 的 `assistantAdministrator` 是
// 同一条判据,这里抽成公共的)。
//
// 特性路由(users-router.ts、developer-router.ts …)不直接 import router.ts —— 那会绕成环。
// router.ts 把自己的 businessProcedure / actorFor 装进 `ProcedureKit` 递给它们,它们返回一组
// 过程,router.ts 再 `...` 进 manusDomain。
import { domainPlan } from './plan';
import type { DomainActor } from './types';

export function isAdministrator(actor: Pick<DomainActor, 'role'>): boolean {
  return domainPlan.policies.some(policy => policy.kind === 'role' && policy.id === actor.role && policy.definition.access === '*');
}

/** 契约里的角色清单,给「允许的角色」勾选框用。 */
export function roleOptions(): { id: string; label: string }[] {
  return domainPlan.policies
    .filter(policy => policy.kind === 'role')
    .map(policy => ({ id: policy.id, label: typeof policy.definition.label === 'string' ? policy.definition.label : policy.id }));
}

/** router.ts 递给特性路由的工具包;类型宽松是刻意的,tRPC 的 builder 泛型在这里没有价值。 */
export type ProcedureKit = {
  // eslint-disable-next-line @typescript-eslint/no-explicit-any
  businessProcedure: any;
  // eslint-disable-next-line @typescript-eslint/no-explicit-any
  publicProcedure: any;
  /** 当前请求的身份;未登录时是产品的默认角色(匿名)。 */
  // eslint-disable-next-line @typescript-eslint/no-explicit-any
  actorFor: (ctx: any) => DomainActor;
  /** 已登录且是管理员,否则抛 FORBIDDEN。 */
  // eslint-disable-next-line @typescript-eslint/no-explicit-any
  requireAdministrator: (ctx: any, what?: string) => DomainActor;
  /** 已登录(有账号身份),否则抛 UNAUTHORIZED。 */
  // eslint-disable-next-line @typescript-eslint/no-explicit-any
  requireSignedIn: (ctx: any) => DomainActor;
};
