// 开发者能力的 tRPC 过程:API key 与 Webhook 的管理面。router.ts 把它们 `...` 进 manusDomain。
//
// 全部只对管理员开(`kit.requireAdministrator`);`developerStatus` 是唯一一条对任何登录者答话的
// 过程,答的也只是「你是不是管理员」,结构件靠它决定画不画。
import { TRPCError } from '@trpc/server';
import type { AnyTRPCMutationProcedure, AnyTRPCQueryProcedure } from '@trpc/server';
import { z } from 'zod';
import type { ProcedureKit } from './administration';
import { isAdministrator, roleOptions } from './administration';
import { createApiKey, deleteApiKey, listApiKeys, updateApiKey, DEFAULT_RATE_LIMIT_PER_MINUTE } from './api-keys';
import { REST_BASE_PATH } from './rest-api';
import {
  deleteWebhook, listWebhookDeliveries, listWebhooks, replayWebhookDelivery, saveWebhook, sweepWebhooks, testWebhook, webhookEventCatalogue,
  WEBHOOK_MAX_ATTEMPTS, WEBHOOK_PAUSE_AFTER_FAILURES,
} from './webhooks';

const deliveryStatus = z.enum(['pending', 'delivered', 'failed']);

/** 把 `Error` 折成 tRPC 认得的 BAD_REQUEST,不让一句业务拒绝到浏览器变成 500。 */
function refusing<T>(work: () => T): T {
  try { return work(); }
  catch (error) {
    if (error instanceof TRPCError) throw error;
    throw new TRPCError({ code: 'BAD_REQUEST', message: error instanceof Error ? error.message : String(error) });
  }
}

// 返回类型逐条写出来,不是 `Record<string, unknown>`:router.ts 把这张表 `...` 进 `manusDomain`,
// 而 `unknown` 的值在 `AppRouter` 里不是过程 —— 客户端 `trpc.manusDomain.<name>.useQuery` 会答
// 「不存在这个属性」。类型在编译期就被剥掉,运行时一个字节都不变。
export type DeveloperProcedures = {
  developerStatus: AnyTRPCQueryProcedure;
  apiKeysList: AnyTRPCQueryProcedure;
  apiKeysCreate: AnyTRPCMutationProcedure;
  apiKeysUpdate: AnyTRPCMutationProcedure;
  apiKeysDelete: AnyTRPCMutationProcedure;
  webhooksList: AnyTRPCQueryProcedure;
  webhooksSave: AnyTRPCMutationProcedure;
  webhooksDelete: AnyTRPCMutationProcedure;
  webhooksTest: AnyTRPCMutationProcedure;
  webhooksDeliveries: AnyTRPCQueryProcedure;
  webhooksReplay: AnyTRPCMutationProcedure;
  webhooksSweep: AnyTRPCMutationProcedure;
};

export function developerProcedures(kit: ProcedureKit): DeveloperProcedures {
  const { businessProcedure } = kit;
  return {
    developerStatus: businessProcedure.query(({ ctx }: { ctx: unknown }) => {
      const actor = kit.actorFor(ctx);
      return { admin: isAdministrator(actor), restBase: REST_BASE_PATH };
    }),

    apiKeysList: businessProcedure.query(({ ctx }: { ctx: unknown }) => {
      kit.requireAdministrator(ctx, 'API keys');
      return { keys: listApiKeys(), roles: roleOptions(), defaultRateLimit: DEFAULT_RATE_LIMIT_PER_MINUTE, restBase: REST_BASE_PATH };
    }),
    apiKeysCreate: businessProcedure
      .input(z.object({
        name: z.string().min(1).max(120),
        role: z.string().min(1),
        expiresAt: z.number().int().positive().nullable().optional(),
        rateLimit: z.number().int().min(1).max(100_000).optional(),
      }))
      .mutation(({ ctx, input }: { ctx: unknown; input: { name: string; role: string; expiresAt?: number | null; rateLimit?: number } }) => {
        const actor = kit.requireAdministrator(ctx, 'API keys');
        return refusing(() => createApiKey({ ...input, createdBy: actor.id }));
      }),
    apiKeysUpdate: businessProcedure
      .input(z.object({
        id: z.string().min(1),
        name: z.string().min(1).max(120).optional(),
        role: z.string().min(1).optional(),
        enabled: z.boolean().optional(),
        expiresAt: z.number().int().positive().nullable().optional(),
        rateLimit: z.number().int().min(1).max(100_000).optional(),
      }))
      .mutation(({ ctx, input }: { ctx: unknown; input: { id: string; name?: string; role?: string; enabled?: boolean; expiresAt?: number | null; rateLimit?: number } }) => {
        kit.requireAdministrator(ctx, 'API keys');
        const { id, ...patch } = input;
        return refusing(() => updateApiKey(id, patch));
      }),
    apiKeysDelete: businessProcedure
      .input(z.object({ id: z.string().min(1) }))
      .mutation(({ ctx, input }: { ctx: unknown; input: { id: string } }) => {
        kit.requireAdministrator(ctx, 'API keys');
        deleteApiKey(input.id);
        return { ok: true as const };
      }),

    webhooksList: businessProcedure.query(({ ctx }: { ctx: unknown }) => {
      kit.requireAdministrator(ctx, 'webhooks');
      return { webhooks: listWebhooks(), events: webhookEventCatalogue(), maxAttempts: WEBHOOK_MAX_ATTEMPTS, pauseAfterFailures: WEBHOOK_PAUSE_AFTER_FAILURES };
    }),
    webhooksSave: businessProcedure
      .input(z.object({
        id: z.string().min(1).optional(),
        name: z.string().max(120),
        url: z.string().min(1).max(2000),
        secret: z.string().max(500).optional(),
        events: z.array(z.string().min(1)).max(200).optional(),
        enabled: z.boolean().optional(),
      }))
      .mutation(({ ctx, input }: { ctx: unknown; input: { id?: string; name: string; url: string; secret?: string; events?: string[]; enabled?: boolean } }) => {
        const actor = kit.requireAdministrator(ctx, 'webhooks');
        return refusing(() => saveWebhook({ ...input, createdBy: actor.id }));
      }),
    webhooksDelete: businessProcedure
      .input(z.object({ id: z.string().min(1) }))
      .mutation(({ ctx, input }: { ctx: unknown; input: { id: string } }) => {
        kit.requireAdministrator(ctx, 'webhooks');
        deleteWebhook(input.id);
        return { ok: true as const };
      }),
    webhooksTest: businessProcedure
      .input(z.object({ id: z.string().min(1) }))
      .mutation(async ({ ctx, input }: { ctx: unknown; input: { id: string } }) => {
        kit.requireAdministrator(ctx, 'webhooks');
        try { return await testWebhook(input.id); }
        catch (error) { return refusing(() => { throw error; }); }
      }),
    webhooksDeliveries: businessProcedure
      .input(z.object({
        webhookId: z.string().min(1).optional(),
        status: deliveryStatus.optional(),
        cursor: z.string().min(1).optional(),
        limit: z.number().int().min(1).max(100).optional(),
      }).optional())
      .query(({ ctx, input }: { ctx: unknown; input?: { webhookId?: string; status?: 'pending' | 'delivered' | 'failed'; cursor?: string; limit?: number } }) => {
        kit.requireAdministrator(ctx, 'webhooks');
        return listWebhookDeliveries(input ?? {});
      }),
    webhooksReplay: businessProcedure
      .input(z.object({ deliveryId: z.string().min(1) }))
      .mutation(async ({ ctx, input }: { ctx: unknown; input: { deliveryId: string } }) => {
        kit.requireAdministrator(ctx, 'webhooks');
        try { return await replayWebhookDelivery(input.deliveryId); }
        catch (error) { return refusing(() => { throw error; }); }
      }),
    /** 手动扫一趟(不等定时器):管理员在日志页点「立即扫描」。 */
    webhooksSweep: businessProcedure.mutation(async ({ ctx }: { ctx: unknown }) => {
      kit.requireAdministrator(ctx, 'webhooks');
      return sweepWebhooks();
    }),
  };
}
