// platform 工作流的 tRPC 过程:运维面。router.ts 把它们 `...` 进 manusDomain。
//
// 四件事,一个管理页读得完:这台机器现在健康吗(`health.ts`)、附件存在哪、占了多少
// (`file-storage.ts`)、请求量与错误(`observability.ts`)、数据什么时候走(`retention.ts`)。
//
// `platformStatus` 对**任何登录者**答话,但只对管理员给内容 —— 和 `usersStatus` /
// `developerStatus` 同一个形状:`{ admin: false }` 让结构件安静地不画,而一个直接抛
// FORBIDDEN 的查询会让每个非管理员的设置页上出现一条红色的错误提示,说的还是一件他本来
// 就不该关心的事。其余四条一律 `requireAdministrator`。
//
// zod 只在这个文件里出现:`observability.ts` / `retention.ts` 会被适配器测试在一个解析不到
// zod 的目录里直接加载。
import { TRPCError } from '@trpc/server';
import type { AnyTRPCMutationProcedure, AnyTRPCQueryProcedure } from '@trpc/server';
import { z } from 'zod';
import type { ProcedureKit } from './administration';
import { isAdministrator } from './administration';
import { healthSnapshot, packageVersion } from './health';
import { storageAdapterName, storageUsage, fileMaxBytes, allowedMimes } from './file-storage';
import { metricsSnapshot, recentErrors } from './observability';
import {
  RETENTION_DEFAULTS, errorLogSize, lastSweep, retentionPolicy, runRetentionSweep, saveRetentionPolicy,
} from './retention';

/** 把一句业务拒绝折成 BAD_REQUEST,不让它到浏览器变成 500。 */
function refusing<T>(work: () => T): T {
  try { return work(); }
  catch (error) {
    if (error instanceof TRPCError) throw error;
    throw new TRPCError({ code: 'BAD_REQUEST', message: error instanceof Error ? error.message : String(error) });
  }
}

const dayCount = z.number().int().min(0).max(3650);

const retentionInput = z.object({
  trashDays: dayCount.optional(),
  auditDays: dayCount.optional(),
  outboxDays: dayCount.optional(),
  errorLogDays: dayCount.optional(),
  orphanFileDays: dayCount.optional(),
});

// 返回类型逐条写出来,不是 `Record<string, unknown>` —— 和 `users-router.ts` / `developer-router.ts`
// 同一条理由:router.ts 把这张表 `...` 进 `manusDomain`,而 `unknown` 的值在 `AppRouter` 里不是
// 过程,客户端 `trpc.manusDomain.platformStatus.useQuery` 会答「不存在这个属性」。实测:
// `platform-admin.tsx` 的五处调用在 `npx tsc --noEmit` 下全是 TS2339,而服务端一个字节都没错。
// 类型在编译期被剥掉,运行时行为一个字节不变。
export type PlatformProcedures = {
  platformStatus: AnyTRPCQueryProcedure;
  platformRetentionGet: AnyTRPCQueryProcedure;
  platformRetentionSave: AnyTRPCMutationProcedure;
  platformSweepNow: AnyTRPCMutationProcedure;
  platformRecentErrors: AnyTRPCQueryProcedure;
};

export function platformProcedures(kit: ProcedureKit): PlatformProcedures {
  const { businessProcedure } = kit;
  return {
    /**
     * 运维摘要。非管理员拿到 `{ admin: false }`,别的什么都没有。
     *
     * 错误只给**计数**和最后一次的时间;正文在 `platformRecentErrors` 里,那条要管理员。
     * 一条错误消息里可能有记录内容(一个失败的写入会把它试图写的值印进去)。
     */
    platformStatus: businessProcedure.query(({ ctx }: { ctx: unknown }) => {
      const actor = kit.actorFor(ctx);
      if (!isAdministrator(actor)) return { admin: false as const };
      const metrics = metricsSnapshot();
      return {
        admin: true as const,
        version: packageVersion(),
        health: healthSnapshot(),
        storage: {
          ...storageUsage(),
          adapter: storageAdapterName(),
          maxBytes: fileMaxBytes(),
          allowedMimes: [...allowedMimes()].sort(),
        },
        metrics: {
          uptimeSeconds: metrics.uptimeSeconds,
          requests: metrics.requests,
          responseErrors: metrics.responseErrors,
          // 「最近错误数」:进程起来到现在被 `reportError` 收下的条数。
          reportedErrors: metrics.reportedErrors,
          lastErrorAt: metrics.lastErrorAt,
          // 最忙的十条路径就够看了;整张表在 `GET /api/metrics`。
          paths: metrics.paths.slice(0, 10),
        },
        errorLogBytes: errorLogSize(),
        retention: retentionPolicy(),
        lastSweep: lastSweep(),
      };
    }),

    platformRetentionGet: businessProcedure.query(({ ctx }: { ctx: unknown }) => {
      kit.requireAdministrator(ctx, 'retention policy');
      return { policy: retentionPolicy(), defaults: RETENTION_DEFAULTS, lastSweep: lastSweep() };
    }),

    platformRetentionSave: businessProcedure
      .input(retentionInput)
      .mutation(({ ctx, input }: { ctx: unknown; input: z.infer<typeof retentionInput> }) => {
        const actor = kit.requireAdministrator(ctx, 'retention policy');
        return refusing(() => ({ policy: saveRetentionPolicy(input, actor) }));
      }),

    /** 手动跑一趟清理(不等每天那一次)。 */
    platformSweepNow: businessProcedure.mutation(async ({ ctx }: { ctx: unknown }) => {
      kit.requireAdministrator(ctx, 'retention sweep');
      try { return await runRetentionSweep(); }
      catch (error) { return refusing(() => { throw error; }); }
    }),

    platformRecentErrors: businessProcedure
      .input(z.object({ limit: z.number().int().min(1).max(200).optional() }).optional())
      .query(({ ctx, input }: { ctx: unknown; input?: { limit?: number } }) => {
        kit.requireAdministrator(ctx, 'error log');
        return { errors: recentErrors(input?.limit ?? 50) };
      }),
  };
}
