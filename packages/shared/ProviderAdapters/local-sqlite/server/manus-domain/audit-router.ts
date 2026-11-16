// 审计查询的 tRPC 过程;查询、CSV 与 Express 路由本身在 `audit.ts`(zod 无关,测试直接加载)。
import type { AnyTRPCQueryProcedure } from '@trpc/server';
import type { ProcedureKit } from './administration';
import { z } from 'zod';
import { auditFacets, exportAuditCsv, queryAudit, type AuditFilter } from './audit';

export { registerAuditRoutes } from './audit';

const filterInput = z.object({
  source: z.enum(['records', 'security', 'all']).optional(),
  entity: z.string().max(120).optional(),
  action: z.string().max(120).optional(),
  actorId: z.string().max(200).optional(),
  from: z.number().int().nonnegative().optional(),
  to: z.number().int().nonnegative().optional(),
  cursor: z.string().min(1).optional(),
  limit: z.number().int().min(1).max(500).optional(),
});

// 返回类型逐条写出来,不是 `Record<string, unknown>`:router.ts 把这张表 `...` 进 `manusDomain`,
// 而 `unknown` 的值在 `AppRouter` 里不是过程 —— 客户端 `trpc.manusDomain.<name>.useQuery` 会答
// 「不存在这个属性」。类型在编译期就被剥掉,运行时一个字节都不变。
export type AuditProcedures = {
  auditQuery: AnyTRPCQueryProcedure;
  auditFacets: AnyTRPCQueryProcedure;
  auditExportCsv: AnyTRPCQueryProcedure;
};

export function auditProcedures(kit: ProcedureKit): AuditProcedures {
  return {
    auditQuery: kit.businessProcedure
      .input(filterInput.optional())
      .query(({ ctx, input }: { ctx: unknown; input?: AuditFilter }) => {
        kit.requireAdministrator(ctx, 'the audit log');
        return queryAudit(input ?? {});
      }),
    auditFacets: kit.businessProcedure.query(({ ctx }: { ctx: unknown }) => {
      kit.requireAdministrator(ctx, 'the audit log');
      return auditFacets();
    }),
    auditExportCsv: kit.businessProcedure
      .input(filterInput.optional())
      .query(({ ctx, input }: { ctx: unknown; input?: AuditFilter }) => {
        kit.requireAdministrator(ctx, 'the audit log');
        return exportAuditCsv(input ?? {});
      }),
  };
}

