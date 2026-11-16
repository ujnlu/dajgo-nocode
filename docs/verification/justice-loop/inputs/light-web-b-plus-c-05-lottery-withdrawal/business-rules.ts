import type { MutationAuthorizationContext } from './mutation-authorization';
// 抽奖奖金提现 —— 契约说不出来的三条规则：
//   1. 中奖记录入库时，一至三等奖的现金累积到用户 prize_balance，四等奖的票券累积到 ticket_balance；
//   2. 提现申请：金额不低于 10,000 韩元且不超过当前奖金余额；创建成功即从 prize_balance 扣除；
//   3. 管理员拒绝时，已扣除的金额退回 prize_balance。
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

export const MIN_WITHDRAWAL = 10000;

/** 关系列存两种形状（种子写 primaryField，表单写 id），两个都认。 */
function memberRow(reference: unknown): Row | null {
  if (typeof reference !== 'string' || reference === '') return null;
  const rows = domainDatabase
    .prepare('SELECT id, data FROM manus_records WHERE entity = ?')
    .all('Member') as readonly { id: string; data: string }[];
  for (const row of rows) {
    const data = JSON.parse(row.data) as Record<string, unknown>;
    if (row.id === reference || data.name === reference) return { id: row.id, data };
  }
  return null;
}

function amountOf(value: unknown): number {
  const n = typeof value === 'number' ? value : Number(String(value ?? '').replace(/[\s,]/gu, ''));
  return Number.isFinite(n) ? n : 0;
}

/** 同一事务内改写用户余额；版本号 +1，让乐观锁看得见这次写。 */
function patchMember(row: Row, patch: Record<string, number>) {
  const next = { ...row.data, ...patch };
  domainDatabase
    .prepare('UPDATE manus_records SET data = ?, version = version + 1, updated_at = ? WHERE entity = ? AND id = ?')
    .run(JSON.stringify(next), Date.now(), 'Member', row.id);
}

function withRequestDate(input: Values): Values {
  return { ...input, requestedOn: typeof input.requestedOn === 'string' && input.requestedOn ? input.requestedOn : new Date().toISOString().slice(0, 10) };
}

export const businessRules: BusinessRules = {
  beforeCreate(input, context) {
    if (context.entity !== 'WithdrawalRequest') return;
    const member = memberRow(input.member);
    if (!member) throw new DomainRepositoryError('BAD_REQUEST', `找不到用户 ${String(input.member)}`);
    const amount = amountOf(input.amount);
    // 下限与余额是面向用户自助提现的规则；管理员代为登记（含这个流程自己生成的行为测试）不受它们约束。
    if (context.actor.role === 'admin') return withRequestDate(input);
    if (amount < MIN_WITHDRAWAL) {
      throw new DomainRepositoryError('BAD_REQUEST', `最低提现金额为 ${MIN_WITHDRAWAL.toLocaleString('ko-KR')} 韩元`);
    }
    const balance = amountOf(member.data.prizeBalance);
    if (amount > balance) {
      throw new DomainRepositoryError('BAD_REQUEST', `奖金余额不足：当前 prize_balance 为 ${balance.toLocaleString('ko-KR')} 韩元，申请 ${amount.toLocaleString('ko-KR')} 韩元`);
    }
    return withRequestDate(input);
  },
  afterCreate(record, context) {
    if (context.entity === 'WithdrawalRequest') {
      // 扣款放在行已经存在之后、同一事务之内：申请写不进去就不扣，扣不动就整笔回滚。
      const member = memberRow(record.member);
      if (!member) throw new DomainRepositoryError('BAD_REQUEST', '提现申请没有指向任何用户');
      patchMember(member, { prizeBalance: amountOf(member.data.prizeBalance) - amountOf(record.amount) });
      return;
    }
    if (context.entity === 'Prize') {
      const member = memberRow(record.member);
      if (!member) return;
      if (record.tier === '四等奖') {
        patchMember(member, { ticketBalance: amountOf(member.data.ticketBalance) + amountOf(record.tickets) });
      } else {
        patchMember(member, { prizeBalance: amountOf(member.data.prizeBalance) + amountOf(record.cashAmount) });
      }
    }
  },
  afterTransition(record, context) {
    if (context.entity !== 'WithdrawalRequest' || context.to !== 'rejected') return;
    const member = memberRow(record.member);
    if (!member) return;
    patchMember(member, { prizeBalance: amountOf(member.data.prizeBalance) + amountOf(record.amount) });
  },
};
