import type { MutationAuthorizationContext } from './mutation-authorization';
// The rules this business has that no contract can state -- and the one file in
// `server/manus-domain/` the compiler never rewrites.
//
// Everything else in this directory is copied out of the provider adapter on every
// `scaffold`, `force: true`, so an edit there is not overwritten so much as deleted.
// A real run learned that the expensive way: it wrote ~200 lines of a barbershop's own
// rules -- overlapping-appointment refusal, marking a slot reserved when it is booked and
// free again when the booking is cancelled, opening a profile for a new account -- into
// `repository.ts`, and then had to `cp` the file to /tmp and back around each of the two
// rebuilds that followed. Every static gate passed either way; the rules would have been
// gone on the next scaffold with nothing reporting their absence.
//
// So the rules live here and `repository.ts` calls them. That split is what lets both
// halves keep moving: the compiler goes on shipping fixes to `repository.ts` (permission
// scopes, version conflicts, the audit trail), and this file stays yours.
//
// What belongs here is what the contract cannot say: a refusal that has to read other
// rows (does this appointment overlap another one for the same barber), a value derived
// from a related record (the end time is the slot's start plus the service's duration), a
// side effect on a *different* record (the slot this booking consumes). What does not
// belong here is anything the payload can already declare -- permissions, state machines,
// assignment rules, `generatedOnCreate`, workflow steps. A rule written here is invisible
// to `verify`, so a rule the contract could have carried is one the gates stopped seeing.
//
// Refuse by throwing `DomainRepositoryError`; the code chooses the HTTP status the client
// sees -- `CONFLICT` for a double booking (409), `FORBIDDEN` for an authority the roles
// grant too broadly (403), `BAD_REQUEST` for values that do not fit each other (400).
// Anything else thrown here is a 500, which is the honest answer for a bug in a rule.
import { DomainRepositoryError } from './error';
import type { DomainActor, StoredDomainRecord } from './types';

import type { ScheduledJob } from './scheduled-job-types';
import { randomUUID } from 'node:crypto';
import { domainDatabase } from './database';
export type { ScheduledJob } from './scheduled-job-types';

export { DomainRepositoryError };

/** Which write is running, and against what. `record`/`to` are absent on a create. */
export type BusinessRuleContext = {
  readonly entity: string;
  readonly actor: DomainActor;
  /** The stored row before this write. Absent on create. */
  readonly record?: StoredDomainRecord;
  /** The state being moved to. Present on a transition, a state-moving action or primary-state update. */
  readonly to?: string;
  /** Normalized candidate values for this transition; record remains the stored row. */
  readonly values?: Readonly<Record<string, unknown>>;
};

type Values = Record<string, unknown>;

export type BusinessRules = {
  /** Optional restricted system maintenance; ordinary products schedule nothing. */
  readonly scheduledJobs?: readonly ScheduledJob[];
  authorizeMutation?(context: MutationAuthorizationContext): boolean;
  /**
   * The values a create will be prepared from. Return a replacement to derive fields the
   * client did not send (or must not choose); return nothing to leave them as submitted.
   * Runs after the permission check, so a denied actor never reaches it.
   */
  beforeCreate?(input: Values, context: BusinessRuleContext): Values | void;
  /** The record exists. Side effects on other entities go here; it is re-read afterwards. */
  afterCreate?(record: StoredDomainRecord, context: BusinessRuleContext): void;
  /** Same contract as `beforeCreate`, with `context.record` carrying the stored row. */
  beforeUpdate?(input: Values, context: BusinessRuleContext): Values | void;
  /**
   * Ordinary update is persisted; context.record is the old row, record is the new row.
   * Runs before transitioned-record workflows. Synchronous only: throwing rolls back
   * the write and same-database effects. Does not cover internal action/transition writes.
   */
  afterUpdate?(record: StoredDomainRecord, context: BusinessRuleContext): undefined;
  /**
   * Ordinary remove succeeded; record and context.record carry the deleted row.
   * Synchronous only, in the same transaction: throwing rolls back deletion and effects.
   * Queue external work in the database; never start asynchronous work in either hook.
   */
  /**
   * The row is about to be removed: authorization has passed, the referential check has
   * not run yet. This is where a rule releases what it created for this row -- an
   * afterCreate that wrote a dependent (the cleaning task a booking spawns, the ledger
   * line a sale opens) leaves a required reference behind, and without this hook every
   * such parent answers 409「还有 N 条记录引用它」forever, with no seam to let go of the
   * rows that never started. Delete or detach the dependents here; leave the ones that
   * did start and the referential check will still name them. Same transaction, so a
   * throw rolls back everything and a refusal thrown here is the answer the client sees.
   */
  beforeRemove?(record: StoredDomainRecord, context: BusinessRuleContext): void;
  afterRemove?(record: StoredDomainRecord, context: BusinessRuleContext): undefined;
  /** After a successful deletion, inside the same transaction. */
  afterDelete?(record: StoredDomainRecord, context: BusinessRuleContext): void;
  /**
   * A state move the machine allows and the roles permit. Throw to refuse it for a reason
   * only this business knows. Covers `transition`, a command whose workflow moves
   * the state, and ordinary update of the entity's primary state field.
   */
  beforeTransition?(context: BusinessRuleContext): void;
  /** The move is persisted. Side effects on other records go here. */
  afterTransition?(record: StoredDomainRecord, context: BusinessRuleContext): void;
};

// منصة سند — القواعد التي لا يستطيع العقد التصريحي قولها:
//  1. عمولة المزاد بأربعة مستويات تراجع: سوق+فئة ← سوق ← فئة ← عام؛ الدفع المؤجل يخضع لسياسة السوق.
//  2. المزايدة لا تُقبل إلا على مزاد مفتوح وبمبلغ أعلى من الأعلى الحالي؛ الأعلى يُكتب على اللوط.
//  3. إغلاق المزاد يرسّي اللوطات على أعلى مزايدة؛ التسوية تحسب العمولة و15% ضريبة القيمة المضافة وتُنشئ قيدًا محاسبيًا (مدين: النقدية؛ دائن: إيراد المزارع، إيراد العمولة، الضريبة).
//  4. عكس القيد يُنشئ قيدًا مرآة؛ أرصدة الحسابات تُحدَّث من السطور.
//  5. المهام: تسليم الدليل يتطلب صورة؛ التصعيد يرفع مستوى التصعيد ويُنشئ إشعارًا؛ الوظيفة المجدولة تجعل المهام المتأخرة «OVERDUE» تلقائيًا.
//  6. الذكاء الزراعي: تشبّع السوق للصنف = مجموع الإنتاج المتوقع للخطط الجارية ÷ هدف الطلب × 100، مع توصية نصية.
type Row = { id: string } & Record<string, unknown>;
const selectRows = domainDatabase.prepare('SELECT id, data FROM manus_records WHERE entity = ?');
const writeRow = domainDatabase.prepare('UPDATE manus_records SET data = ?, version = version + 1, updated_at = ? WHERE entity = ? AND id = ?');
const insertRow = domainDatabase.prepare('INSERT INTO manus_records (entity, id, owner_id, tenant_id, version, data, created_at, updated_at) VALUES (?, ?, ?, ?, 1, ?, ?, ?)');
const rowsOf = (entity: string): Row[] => (selectRows.all(entity) as { id: string; data: string }[])
  .map(row => ({ ...(JSON.parse(row.data) as Record<string, unknown>), id: row.id }));
const saveRow = (entity: string, row: Row): void => { const { id, ...data } = row; writeRow.run(JSON.stringify(data), Date.now(), entity, id); };
const addRow = (entity: string, data: Record<string, unknown>, actor: DomainActor): Row => {
  const id = randomUUID(); const now = Date.now();
  insertRow.run(entity, id, actor.id ?? null, actor.tenantId ?? null, JSON.stringify(data), now, now);
  return { ...data, id };
};
const num = (value: unknown): number => (typeof value === 'number' ? value : Number(value) || 0);
const money = (value: number): number => Math.round(value * 100) / 100;
const text = (value: unknown): string => (value === null || value === undefined ? '' : String(value)).trim();
const sameRecord = (row: Row, reference: unknown, identity: string): boolean => { const key = text(reference); return key !== '' && (row.id === key || text(row[identity]) === key); };
const findRow = (entity: string, reference: unknown, identity: string): Row | undefined => rowsOf(entity).find(row => sameRecord(row, reference, identity));
const nowIso = (): string => new Date().toISOString();
const VAT_RATE = 0.15;
const GLOBAL_COMMISSION = 5;
const nextNumber = (entity: string, field: string, prefix: string): string => {
  const year = new Date().getUTCFullYear(); const pattern = new RegExp(`^${prefix}-(\\d{4})-(\\d+)$`, 'u'); let max = 0;
  for (const row of rowsOf(entity)) { const m = pattern.exec(text(row[field])); if (m && Number(m[1]) === year) max = Math.max(max, Number(m[2])); }
  return `${prefix}-${year}-${String(max + 1).padStart(4, '0')}`;
};

// ---- الإشعارات ----------------------------------------------------------------------------------
function notify(actor: DomainActor, audience: string, kind: string, title: string, body: string): void {
  addRow('Notification', { title, audience, kind, body, sentAt: nowIso(), status: 'غير مقروء' }, actor);
}

// ---- العمولة (أربعة مستويات) ---------------------------------------------------------------------
/** سوق+فئة ← سوق ← فئة ← عام. تُعيد النسبة والمستوى الذي حُلّت عنده. */
export function resolveCommission(market: Row | undefined, category: Row | undefined): { percent: number; level: string } {
  const policies = rowsOf('MarketPolicy').filter(p => p.active !== false);
  const hits = (predicate: (p: Row) => boolean) => policies.find(predicate);
  const byMarketCategory = market && category ? hits(p => sameRecord(market, p.market, 'name') && sameRecord(category, p.category, 'name')) : undefined;
  if (byMarketCategory) return { percent: num(byMarketCategory.commissionPercent), level: 'سوق+فئة' };
  const byMarket = market ? hits(p => sameRecord(market, p.market, 'name') && !text(p.category)) : undefined;
  if (byMarket) return { percent: num(byMarket.commissionPercent), level: 'سوق' };
  if (market && num(market.commissionPercent) > 0) return { percent: num(market.commissionPercent), level: 'سوق' };
  const byCategory = category ? hits(p => sameRecord(category, p.category, 'name') && !text(p.market)) : undefined;
  if (byCategory) return { percent: num(byCategory.commissionPercent), level: 'فئة' };
  if (category && num(category.defaultCommissionPercent) > 0) return { percent: num(category.defaultCommissionPercent), level: 'فئة' };
  const global = hits(p => !text(p.market) && !text(p.category));
  return { percent: global ? num(global.commissionPercent) : GLOBAL_COMMISSION, level: 'عام' };
}
const policyScope = (input: Values): string => (text(input.market) && text(input.category)) ? 'سوق+فئة' : text(input.market) ? 'سوق' : text(input.category) ? 'فئة' : 'عام';

// ---- المزاد --------------------------------------------------------------------------------------
const lotsOf = (auction: Row): Row[] => rowsOf('AuctionLot').filter(lot => sameRecord(auction, lot.auction, 'title'));
const bidsOf = (lot: Row): Row[] => rowsOf('Bid').filter(bid => sameRecord(lot, bid.lot, 'product'));
function refreshLotHighest(reference: unknown): void {
  const lot = findRow('AuctionLot', reference, 'product'); if (!lot) return;
  const bids = bidsOf(lot).sort((a, b) => num(b.amount) - num(a.amount));
  const top = bids[0];
  for (const bid of bids) { const accepted = top !== undefined && bid.id === top.id; if (Boolean(bid.accepted) !== accepted) saveRow('Bid', { ...bid, accepted }); }
  saveRow('AuctionLot', { ...lot, highestBid: top ? num(top.amount) : 0, highestBidder: top ? text(top.bidderName) : '' });
}
function checkDeferred(input: Values, previous?: Row): void {
  const merged = { ...(previous ?? {}), ...input };
  if (text(merged.paymentTerms) !== 'مؤجل') return;
  const market = findRow('Market', merged.market, 'name');
  if (market && market.deferredPaymentAllowed !== true) throw new DomainRepositoryError('BAD_REQUEST', `سياسة السوق ${text(market.name)} لا تسمح بالدفع المؤجل`);
}
function accountByCode(code: string): Row | undefined { return rowsOf('Account').find(a => text(a.code) === code); }
function refreshAccountBalances(): void {
  const lines = rowsOf('JournalLine'); const entries = rowsOf('JournalEntry');
  for (const account of rowsOf('Account')) {
    const own = lines.filter(line => sameRecord(account, line.account, 'code') && entries.some(e => sameRecord(e, line.entry, 'number')));
    const debit = own.reduce((s, l) => s + num(l.debit), 0); const credit = own.reduce((s, l) => s + num(l.credit), 0);
    const balance = money(['أصول', 'مصروفات'].includes(text(account.type)) ? debit - credit : credit - debit);
    if (num(account.balance) !== balance) saveRow('Account', { ...account, balance });
  }
}
/** تسوية المزاد: عمولة بأربعة مستويات + 15% ضريبة على العمولة، وقيد: مدين النقدية بالإجمالي؛ دائن المزارع بالصافي، إيراد العمولة، الضريبة. */
export function settleAuction(auction: Row, actor: DomainActor): Row {
  const lots = lotsOf(auction);
  const total = money(lots.reduce((s, lot) => s + num(lot.winningBid), 0));
  const market = findRow('Market', auction.market, 'name'); const category = findRow('Category', auction.category, 'name');
  const { percent, level } = resolveCommission(market, category);
  const commission = money(total * percent / 100); const vat = money(commission * VAT_RATE); const net = money(total - commission - vat);
  const entry = addRow('JournalEntry', { number: nextNumber('JournalEntry', 'number', 'JE'), date: nowIso().slice(0, 10), description: `تسوية مزاد ${text(auction.title)} — عمولة ${percent}% (${level})`, source: 'مزاد', auction: auction.id, status: 'مرحّل', notes: `إجمالي ${total} · عمولة ${commission} · ضريبة ${vat} · صافي المزارع ${net}` }, actor);
  const cash = accountByCode('1010') ?? addRow('Account', { code: '1010', name: 'النقدية', type: 'أصول', balance: 0 }, actor);
  const farmerPayable = accountByCode('2010') ?? addRow('Account', { code: '2010', name: 'مستحقات المزارعين', type: 'التزامات', balance: 0 }, actor);
  const commissionRevenue = accountByCode('4010') ?? addRow('Account', { code: '4010', name: 'إيراد عمولات المزاد', type: 'إيرادات', balance: 0 }, actor);
  const vatPayable = accountByCode('2020') ?? addRow('Account', { code: '2020', name: 'ضريبة القيمة المضافة المستحقة', type: 'التزامات', balance: 0 }, actor);
  addRow('JournalLine', { summary: `نقدية مزاد ${text(auction.title)}`, entry: entry.id, account: cash.id, debit: total, credit: 0 }, actor);
  addRow('JournalLine', { summary: `صافي مستحق المزارع`, entry: entry.id, account: farmerPayable.id, debit: 0, credit: net }, actor);
  addRow('JournalLine', { summary: `عمولة المنصة ${percent}%`, entry: entry.id, account: commissionRevenue.id, debit: 0, credit: commission }, actor);
  addRow('JournalLine', { summary: `ضريبة القيمة المضافة 15% على العمولة`, entry: entry.id, account: vatPayable.id, debit: 0, credit: vat }, actor);
  refreshAccountBalances();
  const settled = { ...auction, commissionPercent: percent, commissionAmount: commission, vatAmount: vat, netToFarmer: net };
  saveRow('Auction', settled);
  notify(actor, 'farmer', 'مزاد', `تمت تسوية مزاد ${text(auction.title)}`, `الإجمالي ${total} ر.س، العمولة ${commission} ر.س (${percent}% · ${level})، الضريبة ${vat} ر.س، صافيك ${net} ر.س`);
  notify(actor, 'finance', 'مزاد', `قيد جديد ${text(entry.number)}`, `تم ترحيل قيد تسوية مزاد ${text(auction.title)} تلقائيًا`);
  return settled;
}

// ---- الذكاء الزراعي ------------------------------------------------------------------------------
const DEMAND_KG: Record<string, number> = { 'طماطم': 120000, 'خيار': 80000, 'فلفل': 40000, 'تمر خلاص': 200000, 'تمر سكري': 150000 };
export function saturationOf(variety: string, plans: Row[]): number {
  const target = DEMAND_KG[variety] ?? 100000;
  const planned = plans.filter(p => text(p.variety) === variety && ['نمو', 'حصاد', 'مخطط'].includes(text(p.stage)))
    .reduce((s, p) => s + num(p.expectedYieldKg) * (num(p.confidence) > 0 ? num(p.confidence) / 100 : 1), 0);
  return Math.round(planned / target * 1000) / 10;
}
const adviceFor = (saturation: number): string => saturation >= 100 ? 'السوق مشبّع — يُنصح بتغيير الصنف أو تأجيل الزراعة' : saturation >= 70 ? 'اقتراب من التشبّع — قلّل الكمية أو نوّع الأصناف' : 'طلب متاح — الزراعة مناسبة';
function refreshSaturation(variety: string): void {
  const plans = rowsOf('GreenhousePlan'); const saturation = saturationOf(variety, plans);
  for (const plan of plans.filter(p => text(p.variety) === variety)) saveRow('GreenhousePlan', { ...plan, saturation, advice: adviceFor(saturation) });
}

export const businessRules: BusinessRules = {
  // المهام المتأخرة تُصعَّد تلقائيًا كل صباح: ما تجاوز تاريخ استحقاقه ولم يُسلَّم يصبح «متأخرة».
  scheduledJobs: [{
    id: 'overdue-tasks', dailyAt: '06:00', timezone: 'Asia/Riyadh', entity: 'Task',
    where: [{ field: 'dueDate', operator: 'dateBeforeToday' }, { field: 'status', operator: 'notIn', values: ['OVERDUE', 'AWAITING_CONFIRMATION', 'CRITICAL_CONFIRMATION', 'COMPLETED', 'CANCELLED', 'DORMANT'] }],
    set: { status: 'OVERDUE' }, auditAction: 'task_overdue_escalation',
  }],
  beforeCreate(input, context) {
    switch (context.entity) {
      case 'MarketPolicy': return { ...input, scope: policyScope(input) };
      case 'Auction': { checkDeferred(input); return { ...input, commissionPercent: 0, commissionAmount: 0, vatAmount: 0, netToFarmer: 0 }; }
      case 'AuctionLot': return { ...input, highestBid: 0, highestBidder: '', winningBid: 0 };
      case 'Bid': {
        const lot = findRow('AuctionLot', input.lot, 'product'); if (!lot) return input;
        const auction = findRow('Auction', lot.auction, 'title');
        if (auction && text(auction.status) !== 'مفتوح') throw new DomainRepositoryError('BAD_REQUEST', `المزاد ${text(auction.title)} ليس مفتوحًا للمزايدة`);
        if (text(lot.status) !== 'معروض') throw new DomainRepositoryError('BAD_REQUEST', `اللوط ${text(lot.product)} غير معروض`);
        const floor = Math.max(num(lot.highestBid), num(lot.startingPrice));
        if (num(input.amount) <= floor) throw new DomainRepositoryError('BAD_REQUEST', `المزايدة يجب أن تتجاوز ${floor} ر.س (الأعلى الحالي / السعر الافتتاحي)`);
        return { ...input, placedAt: text(input.placedAt) || nowIso(), accepted: false };
      }
      case 'Task': return { ...input, escalationLevel: num(input.escalationLevel) };
      case 'GreenhousePlan': return { ...input, saturation: 0, advice: '' };
      default: return input;
    }
  },
  afterCreate(record, context) {
    const row = record as Row;
    switch (context.entity) {
      case 'Bid': refreshLotHighest(row.lot); return;
      case 'JournalLine': refreshAccountBalances(); return;
      case 'GreenhousePlan': refreshSaturation(text(row.variety)); return;
      case 'Task': if (text(row.assignee)) notify(context.actor, 'worker', 'مهمة', `مهمة جديدة: ${text(row.title)}`, `الاستحقاق ${text(row.dueDate)} — ${text(row.priority)}`); return;
      default: return;
    }
  },
  beforeUpdate(input, context) {
    const current = context.record as Row | undefined;
    switch (context.entity) {
      case 'MarketPolicy': return { ...input, scope: policyScope({ ...(current ?? {}), ...input }) };
      case 'Auction': { checkDeferred(input, current); return input; }
      default: return input;
    }
  },
  afterUpdate(record, context) {
    const row = record as Row;
    if (context.entity === 'Bid') refreshLotHighest(row.lot);
    if (context.entity === 'JournalLine') refreshAccountBalances();
    if (context.entity === 'GreenhousePlan') { refreshSaturation(text(row.variety)); const before = context.record as Row | undefined; if (before && text(before.variety) !== text(row.variety)) refreshSaturation(text(before.variety)); }
    return undefined;
  },
  afterDelete(record, context) {
    const row = record as Row;
    if (context.entity === 'Bid') refreshLotHighest(row.lot);
    if (context.entity === 'JournalLine') refreshAccountBalances();
    if (context.entity === 'GreenhousePlan') refreshSaturation(text(row.variety));
  },
  beforeTransition(context) {
    const row = context.record as Row | undefined; if (!row) return;
    if (context.entity === 'Auction' && context.to === 'مغلق' && lotsOf(row).length === 0) throw new DomainRepositoryError('BAD_REQUEST', 'لا يمكن إغلاق مزاد بلا لوطات');
    if (context.entity === 'Auction' && context.to === 'مسوّى' && lotsOf(row).every(lot => num(lot.winningBid) === 0)) throw new DomainRepositoryError('BAD_REQUEST', 'لا توجد لوطات مرسّاة: لا شيء لتسويته');
  },
  afterTransition(record, context) {
    const row = record as Row;
    if (context.entity === 'Auction' && context.to === 'مغلق') {
      for (const lot of lotsOf(row)) {
        if (text(lot.status) !== 'معروض') continue;
        const top = bidsOf(lot).sort((a, b) => num(b.amount) - num(a.amount))[0];
        saveRow('AuctionLot', top ? { ...lot, winningBid: num(top.amount), highestBid: num(top.amount), highestBidder: text(top.bidderName), status: 'مرسى' } : { ...lot, status: 'غير مباع' });
        if (top) notify(context.actor, 'buyer', 'مزاد', `رسا عليك لوط ${text(lot.product)}`, `المبلغ ${num(top.amount)} ر.س في مزاد ${text(row.title)}`);
      }
      return;
    }
    if (context.entity === 'Auction' && context.to === 'مسوّى') { settleAuction(row, context.actor); return; }
    if (context.entity === 'JournalEntry' && context.to === 'معكوس') {
      const mirror = addRow('JournalEntry', { number: nextNumber('JournalEntry', 'number', 'JE'), date: nowIso().slice(0, 10), description: `عكس القيد ${text(row.number)}: ${text(row.description)}`, source: 'عكس', auction: row.auction, status: 'مرحّل', notes: `قيد عكسي تلقائي للقيد ${text(row.number)}` }, context.actor);
      for (const line of rowsOf('JournalLine').filter(l => sameRecord(row, l.entry, 'number'))) addRow('JournalLine', { summary: `عكس: ${text(line.summary)}`, entry: mirror.id, account: line.account, debit: num(line.credit), credit: num(line.debit) }, context.actor);
      refreshAccountBalances(); return;
    }
    if (context.entity === 'Task') {
      if (context.to === 'OVERDUE' || context.to === 'CRITICAL_CONFIRMATION') {
        saveRow('Task', { ...row, escalationLevel: num(row.escalationLevel) + 1 });
        notify(context.actor, 'farmer', 'مهمة', `تصعيد: ${text(row.title)}`, context.to === 'OVERDUE' ? `المهمة تجاوزت الاستحقاق ${text(row.dueDate)} — مستوى التصعيد ${num(row.escalationLevel) + 1}` : `التأكيد متأخر — مستوى التصعيد ${num(row.escalationLevel) + 1}`);
      }
      if (context.to === 'AWAITING_CONFIRMATION') notify(context.actor, 'farmer', 'مهمة', `بانتظار تأكيدك: ${text(row.title)}`, 'سلّم العامل دليل الإنجاز');
      if (context.to === 'COMPLETED') notify(context.actor, 'worker', 'مهمة', `تم تأكيد إنجاز ${text(row.title)}`, 'شكرًا، أُغلقت المهمة');
      return;
    }
    if (context.entity === 'GreenhousePlan') refreshSaturation(text(row.variety));
  },
};
