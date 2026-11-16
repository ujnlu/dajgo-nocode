// RoseSMS V2 自己的规则,契约说不出来的那几条:
//   1. 短信计费:GSM-7 字符集 160 字/段(多段 153),含非 GSM 字符(中文等)70 字/段(多段 67);扣除信用 = 分段数。
//      建单时服务端算出字符数/分段数/扣除信用;单条扣 2 信用及以上必须先确认(confirmed),未确认不能发送。
//   2. 余额规则:发送前余额必须 ≥ 扣除信用,否则拒绝并转「余额不足」;发送成功后扣余额并写一条「扣除」流水。
//   3. 信用额度:用户余额不能超过管理员定义的额度 —— 充值超过额度、把余额改到额度之上都被拒绝;额度下调到余额以下也拒绝。
//   4. 充值流水 → 余额加上去(封顶额度),流水记「变动后余额」。停用的用户不能发送。
import { randomUUID } from 'node:crypto';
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
const relatedRow = (entity: string, reference: unknown, primaryField: string): Row | null => (typeof reference === 'string' && reference !== '') ? rowsOf(entity).find(row => row.id === reference || row[primaryField] === reference) ?? null : null;
const writeRow = domainDatabase.prepare('UPDATE manus_records SET data = ?, version = version + 1, updated_at = ? WHERE entity = ? AND id = ?');
const insertRow = domainDatabase.prepare('INSERT INTO manus_records (entity, id, owner_id, tenant_id, version, data, created_at, updated_at) VALUES (?, ?, ?, ?, 1, ?, ?, ?)');
function saveRow(entity: string, row: Row): void { const { id, ...data } = row; writeRow.run(JSON.stringify(data), Date.now(), entity, id); }
function addRow(entity: string, data: Record<string, unknown>, actor: DomainActor): Row { const id = randomUUID(); const now = Date.now(); insertRow.run(entity, id, actor.id, actor.tenantId ?? null, JSON.stringify(data), now, now); return { id, ...data }; }
const text = (value: unknown): string => (typeof value === 'string' ? value : '');
const num = (value: unknown): number => { const n = typeof value === 'number' ? value : Number(value); return Number.isFinite(n) ? n : 0; };

// GSM 03.38 基本字符集(含扩展表里的 7 个字符按 2 字计)。
const GSM_BASIC = '@£$¥èéùìòÇ\nØø\rÅåΔ_ΦΓΛΩΠΨΣΘΞÆæßÉ !"#¤%&\'()*+,-./0123456789:;<=>?¡ABCDEFGHIJKLMNOPQRSTUVWXYZÄÖÑÜ§¿abcdefghijklmnopqrstuvwxyzäöñüà';
const GSM_EXT = '^{}\\[~]|€';
export function smsMetrics(content: string): { charCount: number; segments: number; creditCost: number; unicode: boolean } {
  const chars = [...content];
  const unicode = chars.some(char => !GSM_BASIC.includes(char) && !GSM_EXT.includes(char));
  const charCount = unicode ? chars.length : chars.reduce((sum, char) => sum + (GSM_EXT.includes(char) ? 2 : 1), 0);
  const single = unicode ? 70 : 160; const multi = unicode ? 67 : 153;
  const segments = charCount === 0 ? 0 : charCount <= single ? 1 : Math.ceil(charCount / multi);
  return { charCount, segments, creditCost: segments, unicode };
}

function customerOf(reference: unknown): Row | null { return relatedRow('Customer', reference, 'name'); }

export const businessRules: BusinessRules = {
  beforeCreate(input, context) {
    if (context.entity === 'SmsMessage') {
      const metrics = smsMetrics(text(input.content));
      const sender = customerOf(input.sender);
      if (sender && text(sender.status) === '已停用') throw new DomainRepositoryError('BAD_REQUEST', `用户「${text(sender.name)}」已停用，不能发送短信。`);
      const deliveryNote = metrics.creditCost >= 2
        ? `⚠ 本条短信共 ${metrics.charCount} 字，将拆成 ${metrics.segments} 段，扣除 ${metrics.creditCost} 信用；请确认后再发送。`
        : `${metrics.charCount} 字 · 1 段 · 扣除 1 信用`;
      return { ...input, charCount: metrics.charCount, segments: metrics.segments, creditCost: metrics.creditCost,
        confirmed: metrics.creditCost >= 2 ? Boolean(input.confirmed) : true, status: '待确认', deliveryNote: text(input.deliveryNote) || deliveryNote };
    }
    if (context.entity === 'Customer') {
      if (num(input.balance) > num(input.creditLimit)) throw new DomainRepositoryError('BAD_REQUEST', `余额 ${num(input.balance)} 不能超过信用额度 ${num(input.creditLimit)}。`);
      return { ...input, createdOn: text(input.createdOn) || new Date().toISOString().slice(0, 10) };
    }
    if (context.entity === 'CreditTransaction') {
      const customer = customerOf(input.customer);
      if (!customer) return { ...input, occurredAt: new Date().toISOString() };
      const kind = text(input.kind); const amount = num(input.amount);
      let after = num(customer.balance);
      if (kind === '充值') {
        after = num(customer.balance) + amount;
        if (after > num(customer.creditLimit)) throw new DomainRepositoryError('BAD_REQUEST', `充值 ${amount} 后余额 ${after} 将超过信用额度 ${num(customer.creditLimit)}。`);
      } else if (kind === '扣除') {
        after = num(customer.balance) - amount;
        if (after < 0) throw new DomainRepositoryError('BAD_REQUEST', '余额不足，无法扣除。');
      } else if (kind === '额度调整') {
        if (amount < num(customer.balance)) throw new DomainRepositoryError('BAD_REQUEST', `新额度 ${amount} 低于当前余额 ${num(customer.balance)}。`);
        after = num(customer.balance);
      }
      return { ...input, balanceAfter: after, occurredAt: text(input.occurredAt) || new Date().toISOString() };
    }
    return input;
  },
  afterCreate(record, context) {
    if (context.entity !== 'CreditTransaction') return;
    const row = record as Row; const customer = customerOf(row.customer);
    if (!customer) return;
    const kind = text(row.kind); const amount = num(row.amount);
    if (kind === '充值') saveRow('Customer', { ...customer, balance: num(customer.balance) + amount });
    else if (kind === '额度调整') saveRow('Customer', { ...customer, creditLimit: amount });
  },
  beforeUpdate(input, context) {
    if (context.entity === 'Customer') {
      const merged = { ...(context.record ?? {}), ...input };
      if (num(merged.balance) > num(merged.creditLimit)) throw new DomainRepositoryError('BAD_REQUEST', `余额 ${num(merged.balance)} 不能超过信用额度 ${num(merged.creditLimit)}。`);
    }
    if (context.entity === 'SmsMessage' && typeof input.content === 'string') {
      const metrics = smsMetrics(input.content);
      return { ...input, charCount: metrics.charCount, segments: metrics.segments, creditCost: metrics.creditCost, confirmed: metrics.creditCost >= 2 ? Boolean(input.confirmed ?? context.record?.confirmed) : true };
    }
    return input;
  },
  beforeTransition(context) {
    if (context.entity !== 'SmsMessage' || context.to !== '已发送') return;
    const message = context.record as Row | undefined; if (!message) return;
    const sender = customerOf(message.sender);
    if (!sender) throw new DomainRepositoryError('BAD_REQUEST', '找不到发送用户。');
    if (text(sender.status) === '已停用') throw new DomainRepositoryError('BAD_REQUEST', '用户已停用，不能发送。');
    if (num(message.creditCost) >= 2 && message.confirmed !== true) throw new DomainRepositoryError('BAD_REQUEST', `本条短信将扣除 ${num(message.creditCost)} 信用，请先勾选「已确认扣除」再发送。`);
    if (num(sender.balance) < num(message.creditCost)) {
      saveRow('SmsMessage', { ...message, status: '余额不足', deliveryNote: `余额 ${num(sender.balance)} 不足以扣除 ${num(message.creditCost)} 信用。` });
      throw new DomainRepositoryError('BAD_REQUEST', `余额不足：当前 ${num(sender.balance)} 信用，本条需要 ${num(message.creditCost)}。`);
    }
  },
  afterTransition(record, context) {
    if (context.entity !== 'SmsMessage' || text((record as Row).status) !== '已发送') return;
    const message = record as Row; const sender = customerOf(message.sender); if (!sender) return;
    const cost = num(message.creditCost); const after = num(sender.balance) - cost;
    saveRow('Customer', { ...sender, balance: after });
    addRow('CreditTransaction', { customer: sender.id, kind: '扣除', amount: cost, balanceAfter: after, message: message.id, note: `短信 ${text(message.code)} → ${text(message.recipient)}`, occurredAt: new Date().toISOString() }, context.actor);
    saveRow('SmsMessage', { ...message, providerRef: text(message.providerRef) || `mock-${message.id.slice(0, 8)}`, deliveryNote: `已通过 HTTP SMS API 提交（mock）；扣除 ${cost} 信用，余额 ${after}。` });
  },
};
export default businessRules;
