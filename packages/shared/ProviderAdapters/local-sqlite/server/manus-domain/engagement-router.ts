// engagement 工作流的过程,一处装配:站内通知、审计查询、套餐配额。
//
// router.ts 只要 `...engagementProcedures(kit)` 一行;三个来源各自的过程仍按前缀分开
// (`notifications*` / `audit*` / `quota*`),互不撞名。zod 只在 *-router.ts 里出现:
// `notifications.ts` / `quota.ts` / `audit.ts` 被适配器测试在没有 zod 的目录里直接加载。
import type { AnyTRPCMutationProcedure, AnyTRPCQueryProcedure } from '@trpc/server';
import type { ProcedureKit } from './administration';
import { z } from 'zod';
import { listNotifications, markAllRead, markRead, unreadCount } from './notifications';
import { cancelPendingChange, changePlan, confirmPlanChange, quotaStatus, upsertPlan, type PaymentAdapterId } from './quota';
import { auditProcedures, type AuditProcedures } from './audit-router';

export { registerAuditRoutes } from './audit';

// 返回类型逐条写出来,不是 `Record<string, unknown>`:router.ts 把这张表 `...` 进 `manusDomain`,
// 而 `unknown` 的值在 `AppRouter` 里不是过程 —— 客户端 `trpc.manusDomain.<name>.useQuery` 会答
// 「不存在这个属性」。类型在编译期就被剥掉,运行时一个字节都不变。
export type NotificationProcedures = {
  notificationsUnread: AnyTRPCQueryProcedure;
  notificationsList: AnyTRPCQueryProcedure;
  notificationsMarkRead: AnyTRPCMutationProcedure;
  notificationsMarkAllRead: AnyTRPCMutationProcedure;
};

export function notificationsProcedures(kit: ProcedureKit): NotificationProcedures {
  return {
    notificationsUnread: kit.businessProcedure.query(({ ctx }: { ctx: unknown }) => {
      const actor = kit.requireSignedIn(ctx);
      return { count: unreadCount(actor.id) };
    }),
    notificationsList: kit.businessProcedure
      .input(z.object({ limit: z.number().int().min(1).max(100).optional(), cursor: z.string().min(1).optional(), unreadOnly: z.boolean().optional() }).optional())
      .query(({ ctx, input }: { ctx: unknown; input?: { limit?: number; cursor?: string; unreadOnly?: boolean } }) => {
        const actor = kit.requireSignedIn(ctx);
        return listNotifications(actor.id, input ?? {});
      }),
    notificationsMarkRead: kit.businessProcedure
      .input(z.object({ ids: z.array(z.string().min(1)).min(1).max(100) }))
      .mutation(({ ctx, input }: { ctx: unknown; input: { ids: string[] } }) => {
        const actor = kit.requireSignedIn(ctx);
        return { changed: markRead(input.ids, actor.id) };
      }),
    notificationsMarkAllRead: kit.businessProcedure.mutation(({ ctx }: { ctx: unknown }) => {
      const actor = kit.requireSignedIn(ctx);
      return { changed: markAllRead(actor.id) };
    }),
  };
}

const planInput = z.object({
  id: z.string().regex(/^[a-z][a-z0-9_-]{0,31}$/u),
  name: z.string().min(1).max(60),
  seatLimit: z.number().int().min(0).nullable(),
  recordLimit: z.number().int().min(0).nullable(),
  storageLimitBytes: z.number().int().min(0).nullable(),
  features: z.record(z.string(), z.boolean()).default({}),
  priceNote: z.string().max(200).default(''),
});

export type QuotaProcedures = {
  quotaStatus: AnyTRPCQueryProcedure;
  quotaChangePlan: AnyTRPCMutationProcedure;
  quotaConfirmChange: AnyTRPCMutationProcedure;
  quotaCancelChange: AnyTRPCMutationProcedure;
  quotaSavePlan: AnyTRPCMutationProcedure;
};

export function quotaProcedures(kit: ProcedureKit): QuotaProcedures {
  return {
    quotaStatus: kit.businessProcedure.query(({ ctx }: { ctx: unknown }) => {
      kit.requireAdministrator(ctx, 'plans and quotas');
      return quotaStatus();
    }),
    quotaChangePlan: kit.businessProcedure
      .input(z.object({ planId: z.string().min(1), adapter: z.enum(['manual', 'mock', 'stripe']).optional() }))
      .mutation(({ ctx, input }: { ctx: unknown; input: { planId: string; adapter?: PaymentAdapterId } }) => {
        kit.requireAdministrator(ctx, 'plans and quotas');
        return changePlan(input.planId, input.adapter);
      }),
    quotaConfirmChange: kit.businessProcedure
      .input(z.object({ confirmationId: z.string().min(1) }))
      .mutation(({ ctx, input }: { ctx: unknown; input: { confirmationId: string } }) => {
        kit.requireAdministrator(ctx, 'plans and quotas');
        return confirmPlanChange(input.confirmationId);
      }),
    quotaCancelChange: kit.businessProcedure.mutation(({ ctx }: { ctx: unknown }) => {
      kit.requireAdministrator(ctx, 'plans and quotas');
      return cancelPendingChange();
    }),
    quotaSavePlan: kit.businessProcedure
      .input(planInput)
      .mutation(({ ctx, input }: { ctx: unknown; input: z.infer<typeof planInput> }) => {
        kit.requireAdministrator(ctx, 'plans and quotas');
        return upsertPlan({ ...input, features: input.features ?? {}, priceNote: input.priceNote ?? '' });
      }),
  };
}

export function engagementProcedures(kit: ProcedureKit): NotificationProcedures & AuditProcedures & QuotaProcedures {
  return { ...notificationsProcedures(kit), ...auditProcedures(kit), ...quotaProcedures(kit) };
}
