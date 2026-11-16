// Settori 自己的规则,契约说不出来的那几条:
//   1. 新建 sector 时 active 必须为 true(服务端强制,不接受客户端传 false)。
//   2. 改名时记下改名前的名称(oldName),名称不能与另一条有效 sector 重复。
//   3. 软删除:active 从 true 变为 false 时盖上软删除时间;不允许把已软删除的记录再改名。
import { DomainRepositoryError } from './error';
import { domainDatabase } from './database';
import type { DomainActor, StoredDomainRecord } from './types';
import type { MutationAuthorizationContext } from './mutation-authorization';
import type { ScheduledJob } from './scheduled-job-types';
export type { ScheduledJob } from './scheduled-job-types';
export { DomainRepositoryError };
export type BusinessRuleContext = { readonly entity: string; readonly actor: DomainActor; readonly record?: StoredDomainRecord; readonly to?: string; readonly values?: Readonly<Record<string, unknown>>; };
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
type Row = { id: string } & Record<string, unknown>;
const rowsOf = (entity: string): Row[] => (domainDatabase.prepare('SELECT id, data FROM manus_records WHERE entity = ?').all(entity) as { id: string; data: string }[]).map(row => ({ ...(JSON.parse(row.data) as Record<string, unknown>), id: row.id }));
const text = (value: unknown): string => (typeof value === 'string' ? value : '');
const norm = (value: unknown): string => text(value).trim().toLocaleLowerCase('en');

function refuseDuplicateName(name: unknown, exceptId?: string): void {
  const wanted = norm(name); if (!wanted) return;
  const clash = rowsOf('Sector').find(row => row.id !== exceptId && row.active !== false && norm(row.name) === wanted);
  if (clash) throw new DomainRepositoryError('BAD_REQUEST', `已存在名为「${text(clash.name)}」的有效 sector。`);
}

export const businessRules: BusinessRules = {
  beforeCreate(input, context) {
    if (context.entity !== 'Sector') return input;
    if (norm(input.name) === '') throw new DomainRepositoryError('BAD_REQUEST', 'sector 名称不能为空。');
    refuseDuplicateName(input.name);
    // 新建时 active 必须为 true —— 不管客户端送了什么。
    return { ...input, active: true };
  },
  beforeUpdate(input, context) {
    if (context.entity !== 'Sector') return input;
    const current = (context.record ?? {}) as Row;
    const renaming = typeof input.name === 'string' && norm(input.name) !== norm(current.name);
    const deactivating = input.active === false && current.active !== false;
    if (current.active === false && renaming) throw new DomainRepositoryError('BAD_REQUEST', '已软删除的 sector 不能改名。');
    if (renaming) { if (norm(input.name) === '') throw new DomainRepositoryError('BAD_REQUEST', 'sector 名称不能为空。'); refuseDuplicateName(input.name, current.id); }
    return {
      ...input,
      ...(renaming ? { renamedFrom: text(current.name) } : {}),
      ...(deactivating ? { deactivatedAt: new Date().toISOString() } : {}),
    };
  },
};
export default businessRules;
