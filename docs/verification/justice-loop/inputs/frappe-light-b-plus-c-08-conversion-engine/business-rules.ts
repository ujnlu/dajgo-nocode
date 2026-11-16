import type { MutationAuthorizationContext } from './mutation-authorization';
// Conversion Engine —— 契约说不出来的两条：
//   1. 访客提交的线索盖上提交日期；没带变体参数时归到「默认变体」（isDefault 的那一行）；
//   2. 漏斗事件没带发生时间时以服务器时钟补齐。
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

/** 默认变体：`isDefault` 为真的那一行；没有就是 key 为 enrollment 的那一行。 */
function defaultVariantId(): string | null {
  const rows = domainDatabase
    .prepare('SELECT id, data FROM manus_records WHERE entity = ?')
    .all('LandingVariant') as readonly { id: string; data: string }[];
  let fallback: string | null = null;
  for (const row of rows) {
    const data = JSON.parse(row.data) as Record<string, unknown>;
    if (data.isDefault === true) return row.id;
    if (data.key === 'enrollment') fallback = row.id;
  }
  return fallback;
}

const isBlank = (value: unknown) => value === undefined || value === null || value === '';

export const businessRules: BusinessRules = {
  beforeCreate(input, context) {
    if (context.entity === 'Lead') {
      const next: Values = { ...input };
      if (isBlank(next.submittedOn)) next.submittedOn = new Date().toISOString().slice(0, 10);
      if (isBlank(next.variant)) {
        const variant = defaultVariantId();
        if (variant) next.variant = variant;
      }
      if (typeof next.zip === 'string') next.zip = next.zip.trim();
      return next;
    }
    if (context.entity === 'FunnelEvent') {
      if (isBlank(input.occurredAt)) return { ...input, occurredAt: new Date().toISOString() };
    }
  },
};
