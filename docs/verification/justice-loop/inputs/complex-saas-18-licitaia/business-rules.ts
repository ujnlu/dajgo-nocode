import type { MutationAuthorizationContext } from './mutation-authorization';
// LicitaIA —— 契约说不出来的三条规则：
//   1. 同步必须按 UF 过滤（禁止全量查询），速率限制固定 1 次/秒；没有 API 凭证（环境变量）时同步记录为「失败」并写清原因与状态码，
//      而不是假装成功；有凭证时标记为「进行中」交给后台任务。
//   2. 报告生成：从招标机会继承客户，盖生成时间、文件名、页数（按描述长度估算），状态「已生成」。
//   3. 客户只能为自己匹配到的招标机会生成报告。
import { DomainRepositoryError } from './error';
import { domainDatabase } from './database';
import type { DomainActor, StoredDomainRecord } from './types';

import type { ScheduledJob } from './scheduled-job-types';
export type { ScheduledJob } from './scheduled-job-types';

export { DomainRepositoryError };

export type BusinessRuleContext = {
  readonly entity: string;
  readonly actor: DomainActor;
  readonly record?: StoredDomainRecord;
  readonly to?: string;
  readonly values?: Readonly<Record<string, unknown>>;
};

type Values = Record<string, unknown>;

export type BusinessRules = {
  readonly scheduledJobs?: readonly ScheduledJob[];
  authorizeMutation?(context: MutationAuthorizationContext): boolean;
  beforeCreate?(input: Values, context: BusinessRuleContext): Values | void;
  afterCreate?(record: StoredDomainRecord, context: BusinessRuleContext): void;
  beforeUpdate?(input: Values, context: BusinessRuleContext): Values | void;
  afterUpdate?(record: StoredDomainRecord, context: BusinessRuleContext): undefined;
  afterRemove?(record: StoredDomainRecord, context: BusinessRuleContext): undefined;
  afterDelete?(record: StoredDomainRecord, context: BusinessRuleContext): void;
  beforeTransition?(context: BusinessRuleContext): void;
  afterTransition?(record: StoredDomainRecord, context: BusinessRuleContext): void;
};

type Row = { id: string; data: Record<string, unknown> };
function rowByReference(entity: string, primaryField: string, reference: unknown): Row | null {
  if (typeof reference !== 'string' || reference === '') return null;
  const rows = domainDatabase.prepare('SELECT id, data FROM manus_records WHERE entity = ?').all(entity) as readonly { id: string; data: string }[];
  for (const row of rows) {
    const data = JSON.parse(row.data) as Record<string, unknown>;
    if (row.id === reference || data[primaryField] === reference) return { id: row.id, data };
  }
  return null;
}
const isBlank = (value: unknown) => value === undefined || value === null || value === '';
const slug = (value: unknown) => String(value ?? '').normalize('NFD').replace(/[̀-ͯ]/gu, '').replace(/[^A-Za-z0-9]+/gu, '-').replace(/^-+|-+$/gu, '').toLowerCase().slice(0, 48) || 'licitacao';

export const businessRules: BusinessRules = {
  beforeCreate(input, context) {
    if (context.entity === 'SyncRun') {
      // 演示数据（管理员播种）自带结果时原样保留。
      if (context.actor.role === 'admin' && !isBlank(input.fetched) && !isBlank(input.status)) return { ...input, rateLimitPerSecond: 1 };
      if (isBlank(input.uf)) throw new DomainRepositoryError('BAD_REQUEST', '同步必须按州（UF）过滤，禁止全量查询');
      const now = new Date().toISOString();
      const token = process.env.ALERTA_LICITACAO_API_KEY;
      if (!token) {
        return {
          ...input, rateLimitPerSecond: 1, startedAt: now, finishedAt: now, fetched: 0, imported: 0, apiStatusCode: 401, status: '失败',
          errorMessage: 'AlertaLicitacao API 未配置：环境变量 ALERTA_LICITACAO_API_KEY 为空（Header Token 认证）。本次同步未发出任何请求；配置凭证后可在本记录上点「重试」。',
        };
      }
      return { ...input, rateLimitPerSecond: 1, startedAt: now, status: '进行中', errorMessage: null };
    }
    if (context.entity === 'PdfReport') {
      const tender = rowByReference('Tender', 'title', input.tender);
      if (!tender) throw new DomainRepositoryError('BAD_REQUEST', `找不到招标机会 ${String(input.tender)}`);
      const description = String(tender.data.description ?? '');
      const pages = Math.max(1, Math.ceil((description.length + 600) / 1800));
      return {
        ...input,
        client: tender.data.client,
        fileName: `${slug(tender.data.title)}-${new Date().toISOString().slice(0, 10)}.pdf`,
        pages,
        generatedAt: new Date().toISOString(),
        status: isBlank(input.status) ? '已生成' : input.status,
      };
    }
  },
};
