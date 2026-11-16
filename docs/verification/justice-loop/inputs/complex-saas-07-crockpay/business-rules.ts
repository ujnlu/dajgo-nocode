import type { MutationAuthorizationContext } from './mutation-authorization';
// Crockpay —— 契约说不出来的四条规则：
//   1. 付款请求创建时盖创建日期与「链接 7 天有效期」；金额默认等于请求金额；
//   2. 智能钱包：一笔支付按付款人来源的优先级 1→2→3 依次尝试（`simulateFailure` 的来源视为扣款失败），
//      第一个成功的来源记为实际扣款来源，全部失败则结果为「失败」；尝试过程写进 attempts；
//   3. 支付成功 → 对应请求转「已支付」，盖支付日期与 payout 日期（T+2）；全部失败 → 请求转「未付（全部来源失败）」；
//   4. 付款人申请关闭账户时按关闭方式算出生效日（即时 = 今天，延迟 N 个月 = 今天 + N 月）；已支付款项不受影响。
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

function rowsOf(entity: string): Row[] {
  return (domainDatabase.prepare('SELECT id, data FROM manus_records WHERE entity = ?').all(entity) as readonly { id: string; data: string }[])
    .map(row => ({ id: row.id, data: JSON.parse(row.data) as Record<string, unknown> }));
}

/** 关系列存两种形状（种子写 primaryField，表单写 id），两个都认。 */
function rowByReference(entity: string, primaryField: string, reference: unknown): Row | null {
  if (typeof reference !== 'string' || reference === '') return null;
  return rowsOf(entity).find(row => row.id === reference || row.data[primaryField] === reference) ?? null;
}

const sameRef = (stored: unknown, row: Row, primaryField: string) => stored === row.id || stored === row.data[primaryField];

function num(value: unknown): number {
  const n = typeof value === 'number' ? value : Number(String(value ?? '').replace(/[\s,€]/gu, ''));
  return Number.isFinite(n) ? n : 0;
}

function patch(entity: string, row: Row, values: Record<string, unknown>) {
  domainDatabase
    .prepare('UPDATE manus_records SET data = ?, version = version + 1, updated_at = ? WHERE entity = ? AND id = ?')
    .run(JSON.stringify({ ...row.data, ...values }), Date.now(), entity, row.id);
}

const isoDate = (date: Date) => date.toISOString().slice(0, 10);
function plusDays(from: string, days: number): string { const d = new Date(`${from}T00:00:00Z`); d.setUTCDate(d.getUTCDate() + days); return isoDate(d); }
function plusMonths(from: string, months: number): string { const d = new Date(`${from}T00:00:00Z`); d.setUTCMonth(d.getUTCMonth() + months); return isoDate(d); }
const today = () => isoDate(new Date());
const isBlank = (value: unknown) => value === undefined || value === null || value === '';

/** 按优先级尝试付款人的启用来源；返回实际扣款来源与尝试记录。 */
function walletAttempt(payer: Row): { source: Row | null; attempts: string } {
  const sources = rowsOf('PaymentSource')
    .filter(row => sameRef(row.data.payer, payer, 'displayName') && row.data.active !== false)
    .sort((a, b) => num(a.data.priority) - num(b.data.priority));
  if (sources.length === 0) return { source: null, attempts: '付款人没有启用的支付来源，无法扣款。' };
  const lines: string[] = [];
  for (const source of sources) {
    const label = `优先级 ${num(source.data.priority)} · ${String(source.data.kind ?? '')}「${String(source.data.label ?? '')}」`;
    if (source.data.simulateFailure === true) { lines.push(`${label} → 扣款失败，自动切换下一来源`); continue; }
    lines.push(`${label} → 扣款成功（da stripe）`);
    return { source, attempts: lines.join('\n') };
  }
  lines.push('全部来源失败 → 标记未付并通知付款人，可手动重试');
  return { source: null, attempts: lines.join('\n') };
}

export const businessRules: BusinessRules = {
  beforeCreate(input, context) {
    if (context.entity === 'PaymentRequest') {
      const created = typeof input.createdOn === 'string' && input.createdOn ? input.createdOn : today();
      return { ...input, createdOn: created, linkExpiresOn: plusDays(created, 7) };
    }
    if (context.entity !== 'Payment') return;
    const request = rowByReference('PaymentRequest', 'reference', input.request);
    if (!request) throw new DomainRepositoryError('BAD_REQUEST', `找不到付款请求 ${String(input.request)}`);
    if (request.data.status === '已支付') throw new DomainRepositoryError('BAD_REQUEST', '这笔付款请求已经支付，已支付款项不可撤销也不可重复支付');
    if (request.data.status === '已取消') throw new DomainRepositoryError('BAD_REQUEST', '这笔付款请求已取消');
    const payer = rowByReference('Payer', 'displayName', input.payer ?? request.data.payer);
    if (!payer) throw new DomainRepositoryError('BAD_REQUEST', '找不到付款人');
    if (payer.data.status === '已关闭') throw new DomainRepositoryError('FORBIDDEN', '账户已关闭，不能再发起支付');
    // 演示数据（管理员播种 / 自带测试）带着自己的结果与来源时原样保留；付款人真实发起的支付走钱包。
    const seeded = context.actor.role === 'admin' && !isBlank(input.result);
    const amount = isBlank(input.amount) ? num(request.data.amount) : num(input.amount);
    const attempt = seeded ? null : walletAttempt(payer);
    const result = seeded ? input.result : attempt!.source ? '成功' : '失败';
    const paidOn = typeof input.paidOn === 'string' && input.paidOn ? input.paidOn : today();
    return {
      ...input,
      payer: payer.id,
      // 存 id 而不是名字：付款人对经销商只有窄读权限，引用校验按可读到的行 id 认。
      dealer: rowByReference('Dealer', 'name', input.dealer ?? request.data.dealer)?.id ?? input.dealer ?? request.data.dealer,
      amount,
      result,
      source: seeded ? input.source : attempt!.source?.id ?? null,
      attempts: seeded ? input.attempts : attempt!.attempts,
      paidOn,
      payoutDate: result === '成功' ? (typeof input.payoutDate === 'string' && input.payoutDate ? input.payoutDate : plusDays(paidOn, 2)) : null,
    };
  },
  afterCreate(record, context) {
    if (context.entity !== 'Payment') return;
    const request = rowByReference('PaymentRequest', 'reference', record.request);
    if (!request) return;
    if (record.result === '成功') {
      patch('PaymentRequest', request, { status: '已支付', paidOn: record.paidOn ?? today(), payoutDate: record.payoutDate ?? plusDays(String(record.paidOn ?? today()), 2) });
    } else if (request.data.status === '待支付') {
      patch('PaymentRequest', request, { status: '未付（全部来源失败）' });
    }
  },
  beforeTransition(context) {
    if (context.entity === 'Payer' && context.to === '关闭申请中') {
      const mode = String(context.values?.closeMode ?? context.record?.closeMode ?? '');
      if (!mode) throw new DomainRepositoryError('BAD_REQUEST', '请选择关闭方式：即时关闭，或延迟 1–3 个月');
    }
  },
  afterTransition(record, context) {
    if (context.entity !== 'Payer') return;
    const row = rowByReference('Payer', 'displayName', record.id);
    if (!row) return;
    if (context.to === '关闭申请中') {
      const mode = String(record.closeMode ?? '');
      const months = mode === '延迟 1 个月' ? 1 : mode === '延迟 2 个月' ? 2 : mode === '延迟 3 个月' ? 3 : 0;
      patch('Payer', row, { closeOn: months === 0 ? today() : plusMonths(today(), months) });
    }
    if (context.to === '活跃') patch('Payer', row, { closeOn: null, closeMode: null });
  },
};
