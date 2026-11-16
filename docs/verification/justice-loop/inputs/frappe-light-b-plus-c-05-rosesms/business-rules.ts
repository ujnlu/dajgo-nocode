import type { MutationAuthorizationContext } from './mutation-authorization';
// RoseSMS V2 —— 契约说不出来的三条规则：
//   1. 一条短信的字符数 / 分段数 / 扣除信用由内容算出（70 字以内 1 段，超过后每 67 字 1 段）—— 与载荷 formula 同一条规则，这里算的是入库值；
//   2. 扣除 2 个及以上信用时必须先勾选确认；发送账户余额不足时拒绝；发送成功即扣除余额；
//   3. 用户的信用余额不能超过管理员分配的额度。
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

/** 字符数、分段数与信用 —— 与载荷里 `segments` 的 formula 逐字同一条规则:
 *  70 个字符以内 1 段,超过后每 67 个字符 1 段;每段 1 个信用。 */
export function smsCost(body: string): { charCount: number; segments: number; creditCost: number } {
  const charCount = Array.from(String(body ?? '')).length;
  const segments = charCount === 0 ? 0 : charCount <= 70 ? 1 : Math.ceil(charCount / 67);
  return { charCount, segments, creditCost: segments };
}

function accountRow(reference: unknown): Row | null {
  if (typeof reference !== 'string' || reference === '') return null;
  const rows = domainDatabase
    .prepare('SELECT id, data FROM manus_records WHERE entity = ?')
    .all('Account') as readonly { id: string; data: string }[];
  for (const row of rows) {
    const data = JSON.parse(row.data) as Record<string, unknown>;
    if (row.id === reference || data.username === reference) return { id: row.id, data };
  }
  return null;
}

function num(value: unknown): number {
  const n = typeof value === 'number' ? value : Number(String(value ?? '').replace(/[\s,]/gu, ''));
  return Number.isFinite(n) ? n : 0;
}

function patchAccount(row: Row, patch: Record<string, number>) {
  domainDatabase
    .prepare('UPDATE manus_records SET data = ?, version = version + 1, updated_at = ? WHERE entity = ? AND id = ?')
    .run(JSON.stringify({ ...row.data, ...patch }), Date.now(), 'Account', row.id);
}

function checkCreditCap(merged: Values) {
  if (merged.creditLimit === undefined || merged.creditBalance === undefined) return;
  if (num(merged.creditBalance) > num(merged.creditLimit)) {
    throw new DomainRepositoryError('BAD_REQUEST', `用户信用不能超过管理员分配的额度：余额 ${num(merged.creditBalance)}，额度 ${num(merged.creditLimit)}`);
  }
}

export const businessRules: BusinessRules = {
  beforeCreate(input, context) {
    if (context.entity === 'Account') { checkCreditCap(input); return; }
    if (context.entity !== 'SmsMessage') return;
    const cost = smsCost(String(input.body ?? ''));
    if (cost.segments === 0) throw new DomainRepositoryError('BAD_REQUEST', '短信内容不能为空');
    if (cost.creditCost >= 2 && input.confirmDeduction !== true) {
      throw new DomainRepositoryError('BAD_REQUEST', `本条短信共 ${cost.charCount} 个字符、${cost.segments} 段，将扣除 ${cost.creditCost} 个信用 —— 请先勾选「我已确认」再发送`);
    }
    const sender = accountRow(input.sender);
    if (!sender) throw new DomainRepositoryError('BAD_REQUEST', `找不到发送账户 ${String(input.sender)}`);
    if (sender.data.status === '停用') throw new DomainRepositoryError('FORBIDDEN', '该账户已停用，不能发送短信');
    const balance = num(sender.data.creditBalance);
    if (balance < cost.creditCost) {
      throw new DomainRepositoryError('BAD_REQUEST', `信用余额不足：当前 ${balance} 个信用，本条需要 ${cost.creditCost} 个`);
    }
    return {
      ...input, ...cost,
      status: '已发送', sentAt: new Date().toISOString(),
      providerMessageId: `RS-${Date.now().toString(36).toUpperCase()}`,
    };
  },
  afterCreate(record, context) {
    if (context.entity !== 'SmsMessage' || record.status !== '已发送') return;
    const sender = accountRow(record.sender);
    if (!sender) return;
    patchAccount(sender, { creditBalance: Math.max(0, num(sender.data.creditBalance) - num(record.creditCost)) });
  },
  beforeUpdate(input, context) {
    if (context.entity === 'Account') checkCreditCap({ ...(context.record ?? {}), ...input });
  },
};
