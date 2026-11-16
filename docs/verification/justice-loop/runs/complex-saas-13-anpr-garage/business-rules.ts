// ANPR Garage 自己的规则,契约说不出来的那几条:
//   1. 计费:按车型 F1–F5 的小时价/全天价;停留 ≤ 容忍分钟(默认 4)免费;超过 5 小时按全天价;不足一小时按一小时。
//      有效订阅(Abbonato)或授权车辆(Residente/Disabile)出场金额为 0。出场时盖出场时间、算停留分钟和金额。
//   2. 收款:预付卡支付从 res1 扣除,余额不足拒绝;余额 < 20€ 卡状态转「余额不足」。现金/POS 计入班次统计。
//   3. 票据:同一车牌同一入场时间只能有一张主票;票据金额取通行记录金额,打印时间服务端盖。
//   4. 充值:余额加上去,记「充值后余额」。洗车/充电按车型价格 + 配件/产品加价;取消时清除关联 sosta 的洗车加价。
//   5. 班次结束:生成轮班摘要 —— 现金、POS、充值分别统计;预付卡抵扣(Utilizzo tess.prep)单独列出不计入其他累计。
//   6. 订阅:到期日已过的订阅每日自动标记「已过期」。远程配置改动记录修改人。数据清理任务执行时给出清理计数。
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
function saveRow(entity: string, row: Row): void { const { id, ...data } = row; writeRow.run(JSON.stringify(data), Date.now(), entity, id); }
const text = (value: unknown): string => (typeof value === 'string' ? value : '');
const num = (value: unknown): number => { const n = typeof value === 'number' ? value : Number(value); return Number.isFinite(n) ? n : 0; };
const money = (value: number): number => Math.round(value * 100) / 100;
const refersTo = (value: unknown, row: Row, primaryField: string): boolean => value === row.id || value === row[primaryField];
void randomUUID;
export const LOW_BALANCE_THRESHOLD = 20;
export const FULL_DAY_AFTER_HOURS = 5;
export const DEFAULT_TOLERANCE_MINUTES = 4;

/** 停留分钟 → 金额:容忍分钟内 0;≤ 5 小时按小时价(向上取整);> 5 小时按全天价。 */
export function parkingFee(minutes: number, type: { hourlyPrice: number; dailyPrice: number; toleranceMinutes?: number }): number {
  const tolerance = type.toleranceMinutes ?? DEFAULT_TOLERANCE_MINUTES;
  if (minutes <= tolerance) return 0;
  if (minutes > FULL_DAY_AFTER_HOURS * 60) return money(type.dailyPrice);
  return money(Math.ceil(minutes / 60) * type.hourlyPrice);
}
const plateOf = (reference: unknown): Row | null => relatedRow('Plate', reference, 'plate');
const typeOf = (plate: Row | null): Row | null => plate ? relatedRow('VehicleType', plate.vehicleType, 'label') : null;
const cardOf = (reference: unknown): Row | null => relatedRow('PrepaidCard', reference, 'cardNo');
const shiftOf = (reference: unknown): Row | null => relatedRow('Shift', reference, 'code');
function freeByRight(plate: Row | null): boolean {
  if (!plate) return false;
  if (['Residente', 'Disabile'].includes(text(plate.authorization))) return true;
  const today = new Date().toISOString().slice(0, 10);
  return rowsOf('Subscription').some(sub => refersTo(sub.plate, plate, 'plate') && text(sub.status) === '有效' && text(sub.endsOn) >= today);
}
function refreshCardStatus(card: Row): void {
  const status = text(card.status) === '已停用' ? '已停用' : num(card.balance) < LOW_BALANCE_THRESHOLD ? '余额不足' : '正常';
  saveRow('PrepaidCard', { ...card, status });
}
function shiftSummary(shift: Row) {
  const passages = rowsOf('Passage').filter(row => refersTo(row.shift, shift, 'code') && text(row.status) === '已支付');
  const cash = money(passages.filter(row => text(row.paymentMethod) === '现金').reduce((s, row) => s + num(row.amount), 0));
  const pos = money(passages.filter(row => text(row.paymentMethod) === 'POS').reduce((s, row) => s + num(row.amount), 0));
  const prepaid = money(passages.filter(row => text(row.paymentMethod) === '预付卡').reduce((s, row) => s + num(row.amount), 0));
  const topUps = rowsOf('TopUp').filter(row => refersTo(row.shift, shift, 'code'));
  const topUpTotal = money(topUps.reduce((s, row) => s + num(row.amount), 0));
  const washes = rowsOf('CarWash').filter(row => refersTo(row.shift, shift, 'code') && text(row.status) !== '已取消');
  const version = rowsOf('ConfigItem').find(row => text(row.key) === 'costanti.version');
  return { cash, pos, prepaid, topUpTotal, passages: passages.length, washes: washes.length, version: text(version?.value) || 'v1' };
}

export const businessRules: BusinessRules = {
  scheduledJobs: [
    { dailyAt: '00:05', timezone: 'Europe/Rome', entity: 'Subscription', where: [{ field: 'endsOn', dateBeforeToday: true }, { field: 'status', notIn: ['已过期', '已取消'] }], set: { status: '已过期' }, auditAction: 'subscription-expired' },
  ] as unknown as readonly ScheduledJob[],
  beforeCreate(input, context) {
    if (context.entity === 'Passage') {
      const plate = plateOf(input.plate);
      if (plate && rowsOf('Passage').some(row => refersTo(row.plate, plate, 'plate') && text(row.status) === '在场')) throw new DomainRepositoryError('BAD_REQUEST', `车牌 ${text(plate.plate)} 仍在场内，不能重复入场。`);
      const open = rowsOf('Shift').find(row => text(row.status) === '进行中');
      return { ...input, status: '在场', ...(open && !input.shift ? { shift: open.id } : {}) };
    }
    if (context.entity === 'Ticket') {
      const passage = relatedRow('Passage', input.passage, 'code');
      if (passage && text(input.kind) === '主票' && rowsOf('Ticket').some(row => refersTo(row.passage, passage, 'code') && text(row.kind) === '主票')) throw new DomainRepositoryError('BAD_REQUEST', `通行记录 ${text(passage.code)}（同一车牌同一入场时间）已有主票。`);
      return { ...input, amount: num(passage?.amount), printedAt: new Date().toISOString(), ...(passage && !input.plate ? { plate: passage.plate } : {}) };
    }
    if (context.entity === 'PrepaidCard') return { ...input, balance: 0, status: '余额不足' };
    if (context.entity === 'TopUp') {
      const card = cardOf(input.card); if (!card) throw new DomainRepositoryError('BAD_REQUEST', '找不到预付卡。');
      if (text(card.status) === '已停用') throw new DomainRepositoryError('BAD_REQUEST', `预付卡 ${text(card.cardNo)} 已停用，不能充值。`);
      const open = rowsOf('Shift').find(row => text(row.status) === '进行中');
      return { ...input, balanceAfter: money(num(card.balance) + num(input.amount)), ...(open && !input.shift ? { shift: open.id } : {}) };
    }
    if (context.entity === 'CarWash') {
      const type = typeOf(plateOf(input.plate));
      const base = text(input.service) === '充电' ? num(type?.chargePrice) : num(type?.washPrice) * (text(input.service) === '内外洗车' ? 1.5 : text(input.service) === '打蜡' ? 2 : 1);
      const extra = (text(input.accessory) && text(input.accessory) !== '无' ? 5 : 0) + (text(input.product) && text(input.product) !== '无' ? 3 : 0);
      if (base <= 0) throw new DomainRepositoryError('BAD_REQUEST', '该车型没有洗车/充电价格，请先在车型价格里维护。');
      const open = rowsOf('Shift').find(row => text(row.status) === '进行中');
      return { ...input, amount: money(base + extra), ...(open && !input.shift ? { shift: open.id } : {}) };
    }
    if (context.entity === 'Shift') {
      const open = rowsOf('Shift').find(row => text(row.status) === '进行中');
      if (open) throw new DomainRepositoryError('BAD_REQUEST', `班次 ${text(open.code)} 仍在进行中，请先结束再开始新班次。`);
      const version = rowsOf('ConfigItem').find(row => text(row.key) === 'costanti.version');
      return { ...input, status: '进行中', configVersion: text(version?.value) || 'v1', cashTotal: 0, posTotal: 0, topUpTotal: 0, prepaidUsedTotal: 0 };
    }
    if (context.entity === 'ConfigItem') return { ...input, updatedBy: context.actor.role };
    return input;
  },
  afterCreate(record, context) {
    const row = record as Row;
    if (context.entity === 'Passage') { const plate = plateOf(row.plate); if (plate) saveRow('Plate', { ...plate, lastSeenAt: text(row.entryAt) }); }
    if (context.entity === 'TopUp') { const card = cardOf(row.card); if (card) refreshCardStatus({ ...card, balance: money(num(card.balance) + num(row.amount)) }); }
  },
  beforeUpdate(input, context) {
    if (context.entity === 'ConfigItem') return { ...input, updatedBy: context.actor.role };
    return input;
  },
  beforeTransition(context) {
    const row = context.record as Row | undefined; if (!row) return;
    if (context.entity === 'Passage' && context.to === '已支付') {
      const method = text(context.values?.paymentMethod ?? row.paymentMethod);
      if (method === '预付卡') {
        const card = cardOf(context.values?.prepaidCard ?? row.prepaidCard) ?? (() => { const plate = plateOf(row.plate); return plate ? rowsOf('PrepaidCard').find(c => refersTo(c.plate, plate, 'plate')) ?? null : null; })();
        if (!card) throw new DomainRepositoryError('BAD_REQUEST', '预付卡支付需要选择一张预付卡（或车牌已关联预付卡）。');
        if (text(card.status) === '已停用') throw new DomainRepositoryError('BAD_REQUEST', `预付卡 ${text(card.cardNo)} 已停用。`);
        if (num(card.balance) < num(row.amount)) throw new DomainRepositoryError('BAD_REQUEST', `预付卡 ${text(card.cardNo)} 余额 ${num(card.balance)} € 不足以抵扣 ${num(row.amount)} €。`);
      }
    }
    if (context.entity === 'CleanupJob' && context.to === '已执行' && text(row.kind) === '完全重置' && !text(row.note)) {
      throw new DomainRepositoryError('BAD_REQUEST', '完全重置前请在说明里写明原因与备份位置。');
    }
  },
  afterTransition(record, context) {
    const row = record as Row;
    if (context.entity === 'Passage' && text(row.status) === '待付款') {
      const plate = plateOf(row.plate); const type = typeOf(plate);
      const minutes = Math.max(0, Math.round((Date.parse(text(row.exitAt)) - Date.parse(text(row.entryAt))) / 60000));
      const amount = freeByRight(plate) || !type ? 0 : parkingFee(minutes, { hourlyPrice: num(type.hourlyPrice), dailyPrice: num(type.dailyPrice), toleranceMinutes: num(type.toleranceMinutes) || DEFAULT_TOLERANCE_MINUTES });
      const wash = rowsOf('CarWash').filter(w => refersTo(w.passage, row, 'code') && text(w.status) !== '已取消').reduce((s, w) => s + num(w.amount), 0);
      const total = money(amount + wash);
      if (total === 0) saveRow('Passage', { ...row, durationMinutes: minutes, amount: 0, status: '免费放行', note: [text(row.note), freeByRight(plate) ? '授权/订阅车辆，免费放行。' : '容忍时间内出场，免费。'].filter(Boolean).join(' ') });
      else saveRow('Passage', { ...row, durationMinutes: minutes, amount: total });
    }
    if (context.entity === 'Passage' && text(row.status) === '已支付') {
      if (text(row.paymentMethod) === '预付卡') {
        const card = cardOf(row.prepaidCard) ?? (() => { const plate = plateOf(row.plate); return plate ? rowsOf('PrepaidCard').find(c => refersTo(c.plate, plate, 'plate')) ?? null : null; })();
        if (card) { refreshCardStatus({ ...card, balance: money(num(card.balance) - num(row.amount)) }); if (!row.prepaidCard) saveRow('Passage', { ...row, prepaidCard: card.id }); }
      }
      const shift = shiftOf(row.shift); if (shift && text(shift.status) === '进行中') { const s = shiftSummary(shift); saveRow('Shift', { ...shift, cashTotal: s.cash, posTotal: s.pos, prepaidUsedTotal: s.prepaid, topUpTotal: s.topUpTotal }); }
    }
    if (context.entity === 'CarWash' && text(row.status) === '已取消') {
      const passage = relatedRow('Passage', row.passage, 'code');
      if (passage && text(passage.status) === '待付款') saveRow('Passage', { ...passage, amount: money(Math.max(0, num(passage.amount) - num(row.amount))), note: [text(passage.note), `洗车 ${text(row.code)} 已取消，金额已扣除。`].filter(Boolean).join(' ') });
    }
    if (context.entity === 'Shift' && text(row.status) === '已结束') {
      const s = shiftSummary(row);
      const summary = `轮班摘要 ${text(row.code)}（costanti.tct ${s.version}）：通行 ${s.passages} 笔，洗车/充电 ${s.washes} 笔。现金 ${s.cash.toFixed(2)} €，POS ${s.pos.toFixed(2)} €，充值 ${s.topUpTotal.toFixed(2)} €（分别统计）。Utilizzo tess.prep（预付卡抵扣）${s.prepaid.toFixed(2)} €，已从 res1 扣除，不计入其他累计。`;
      saveRow('Shift', { ...row, cashTotal: s.cash, posTotal: s.pos, topUpTotal: s.topUpTotal, prepaidUsedTotal: s.prepaid, summary });
    }
    if (context.entity === 'CleanupJob' && text(row.status) === '已执行') {
      const cutoff = Date.now() - 90 * 24 * 3600 * 1000;
      const scope = text(row.scope); const kind = text(row.kind);
      const candidates = scope === '票据' || scope === '收据' ? rowsOf('Ticket') : scope === '订阅' ? rowsOf('Subscription') : scope === '全部' ? [...rowsOf('Ticket'), ...rowsOf('Subscription')] : [];
      const count = kind === '定期清理（90 天）' ? candidates.filter(c => Date.parse(text(c.printedAt) || text(c.endsOn) || '') < cutoff).length : candidates.length;
      saveRow('CleanupJob', { ...row, deletedCount: count, note: [text(row.note), `按「${kind}」策略统计到 ${count} 条可清理记录（图片/票据/收据），车牌与通行记录保留。`].filter(Boolean).join(' ') });
    }
  },
};
export default businessRules;
