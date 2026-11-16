// قواعد منصة سند عبر المستودع الحقيقي (المسار نفسه الذي يستخدمه tRPC). كل سيناريو داخل SAVEPOINT.
import { afterEach, beforeEach, describe, expect, it } from 'vitest';
import { domainRepository } from './repository';
import { domainDatabase } from './database';

const admin = { id: 'admin-probe', role: 'admin' };
const farmer = { id: 'farmer-probe', role: 'farmer' };
const worker = { id: 'worker-probe', role: 'worker' };
const buyer = { id: 'buyer-probe', role: 'buyer' };
const dalal = { id: 'dalal-probe', role: 'dalal' };
const finance = { id: 'finance-probe', role: 'finance' };
const num = (value: unknown): number => Number(value) || 0;
let counter = 0;
const suffix = () => ' T' + Date.now().toString(36) + (counter++).toString(36);
const rowsOf = (entity: string) => domainRepository.list(entity, admin) as unknown as Array<Record<string, unknown>>;
const move = (entity: string, id: string, to: string, actor: { id: string; role: string } = admin) => domainRepository.transition(entity, id, to, num(domainRepository.get(entity, id, admin).version), actor);
const IMG = 'https://images.unsplash.com/photo-1500937386664-56d1dfef3854?auto=format&fit=crop&w=800&q=60';
const farm = () => domainRepository.create('Farm', { name: 'مزرعة' + suffix(), region: 'القصيم' }, farmer);
const market = (commission: number, deferred: boolean) => domainRepository.create('Market', { name: 'سوق' + suffix(), city: 'بريدة', commissionPercent: commission, deferredPaymentAllowed: deferred, status: 'نشط' }, admin);
const category = (commission: number) => domainRepository.create('Category', { name: 'فئة' + suffix(), defaultCommissionPercent: commission }, admin);
const policy = (values: Record<string, unknown>) => domainRepository.create('MarketPolicy', { name: 'سياسة' + suffix(), active: true, ...values }, admin);
const auction = (values: Record<string, unknown>) => domainRepository.create('Auction', { title: 'مزاد' + suffix(), paymentTerms: 'نقدي', auctionDate: '2026-09-06', status: 'مسودة', ...values }, farmer);
const lot = (auctionId: string, start: number) => domainRepository.create('AuctionLot', { product: 'لوط' + suffix(), auction: auctionId, quantity: 100, unit: 'كجم', startingPrice: start, status: 'معروض' }, farmer);
const bid = (lotId: string, name: string, amount: number, actor = buyer) => domainRepository.create('Bid', { bidderName: name, lot: lotId, roundNumber: 1, amount }, actor);

describe('منصة سند — قواعد العمل', () => {
  beforeEach(() => { domainDatabase.exec('SAVEPOINT sanad_probe'); });
  afterEach(() => { domainDatabase.exec('ROLLBACK TO SAVEPOINT sanad_probe'); domainDatabase.exec('RELEASE SAVEPOINT sanad_probe'); });

  it('العمولة بأربعة مستويات: سوق+فئة ← سوق ← فئة ← عام، والنطاق يُشتق على السياسة', () => {
    const m = market(6, true); const c = category(5); const other = category(9);
    const mc = policy({ market: m.id, category: c.id, commissionPercent: 4.5 });
    expect(mc.scope).toBe('سوق+فئة');
    const a1 = auction({ farm: farm().id, market: m.id, category: c.id });
    const l1 = lot(a1.id, 1000); move('Auction', a1.id, 'مفتوح'); bid(l1.id, 'تاجر', 2000); move('Auction', a1.id, 'مغلق', dalal); move('Auction', a1.id, 'مسوّى', finance);
    expect(num(domainRepository.get('Auction', a1.id, admin).commissionPercent)).toBe(4.5);
    // سوق بلا فئة → عمولة السوق (6%)
    const a2 = auction({ farm: farm().id, market: m.id, category: other.id });
    const l2 = lot(a2.id, 1000); move('Auction', a2.id, 'مفتوح'); bid(l2.id, 'تاجر', 2000); move('Auction', a2.id, 'مغلق', dalal); move('Auction', a2.id, 'مسوّى', finance);
    expect(num(domainRepository.get('Auction', a2.id, admin).commissionPercent)).toBe(6);
    // سوق بلا عمولة ولا سياسة → عمولة الفئة (9%)
    const m0 = market(0, false);
    const a3 = auction({ farm: farm().id, market: m0.id, category: other.id });
    const l3 = lot(a3.id, 1000); move('Auction', a3.id, 'مفتوح'); bid(l3.id, 'تاجر', 2000); move('Auction', a3.id, 'مغلق', dalal); move('Auction', a3.id, 'مسوّى', finance);
    expect(num(domainRepository.get('Auction', a3.id, admin).commissionPercent)).toBe(9);
    // لا سوق ولا فئة → السياسة العامة 5%
    const c0 = category(0);
    const a4 = auction({ farm: farm().id, market: m0.id, category: c0.id });
    const l4 = lot(a4.id, 1000); move('Auction', a4.id, 'مفتوح'); bid(l4.id, 'تاجر', 2000); move('Auction', a4.id, 'مغلق', dalal); move('Auction', a4.id, 'مسوّى', finance);
    expect(num(domainRepository.get('Auction', a4.id, admin).commissionPercent)).toBe(5);
  });

  it('الدفع المؤجل يخضع لسياسة السوق: يُرفض في سوق لا يسمح به ويُقبل حيث يُسمح', () => {
    const strict = market(5, false); const lenient = market(5, true); const c = category(5);
    expect(() => auction({ farm: farm().id, market: strict.id, category: c.id, paymentTerms: 'مؤجل', deferredDays: 30 })).toThrow(/لا تسمح بالدفع المؤجل/u);
    const ok = auction({ farm: farm().id, market: lenient.id, category: c.id, paymentTerms: 'مؤجل', deferredDays: 30 });
    expect(ok.paymentTerms).toBe('مؤجل');
  });

  it('المزايدة: تُرفض على مزاد غير مفتوح أو بمبلغ لا يتجاوز الأعلى؛ الأعلى يُكتب على اللوط ويُعلَّم على المزايدة', () => {
    const m = market(5, false); const c = category(5);
    const a = auction({ farm: farm().id, market: m.id, category: c.id }); const l = lot(a.id, 1000);
    expect(() => bid(l.id, 'مبكر', 1500)).toThrow(/ليس مفتوحًا/u);
    move('Auction', a.id, 'مفتوح');
    expect(() => bid(l.id, 'منخفض', 900)).toThrow(/يجب أن تتجاوز 1000/u);
    const first = bid(l.id, 'الأول', 1500);
    expect(first.accepted).toBe(true);
    expect(() => bid(l.id, 'مساوٍ', 1500)).toThrow(/يجب أن تتجاوز 1500/u);
    const second = bid(l.id, 'الثاني', 1800);
    expect(second.accepted).toBe(true);
    expect(domainRepository.get('Bid', first.id, admin).accepted).toBe(false);
    const after = domainRepository.get('AuctionLot', l.id, admin);
    expect(num(after.highestBid)).toBe(1800);
    expect(after.highestBidder).toBe('الثاني');
  });

  it('إغلاق المزاد يرسّي اللوطات؛ التسوية تحسب العمولة و15% ضريبة وتُنشئ قيدًا متوازنًا وتحدّث أرصدة الحسابات وتُرسل إشعارًا', () => {
    const m = market(6, true); const c = category(5);
    const a = auction({ farm: farm().id, market: m.id, category: c.id });
    const l1 = lot(a.id, 10000); const l2 = lot(a.id, 5000); const l3 = lot(a.id, 3000);
    expect(() => move('Auction', a.id, 'مغلق', dalal)).toThrow(); // مسودة → مغلق غير مسموح
    move('Auction', a.id, 'مفتوح');
    bid(l1.id, 'تاجر أ', 18500); bid(l2.id, 'تاجر ب', 13200);
    const closed = move('Auction', a.id, 'مغلق', dalal);
    expect(closed.status).toBe('مغلق');
    expect(domainRepository.get('AuctionLot', l1.id, admin).status).toBe('مرسى');
    expect(num(domainRepository.get('AuctionLot', l1.id, admin).winningBid)).toBe(18500);
    expect(domainRepository.get('AuctionLot', l3.id, admin).status).toBe('غير مباع');
    const entriesBefore = rowsOf('JournalEntry').length; const notesBefore = rowsOf('Notification').length;
    const settled = move('Auction', a.id, 'مسوّى', finance);
    expect(settled.status).toBe('مسوّى');
    const view = domainRepository.get('Auction', a.id, admin);
    expect(num(view.totalSales)).toBe(31700);
    expect(num(view.commissionPercent)).toBe(6);
    expect(num(view.commissionAmount)).toBe(1902);
    expect(num(view.vatAmount)).toBe(285.3);
    expect(num(view.netToFarmer)).toBe(29512.7);
    const entry = rowsOf('JournalEntry').find(e => e.auction === a.id);
    expect(entry).toBeTruthy();
    expect(rowsOf('JournalEntry').length).toBe(entriesBefore + 1);
    expect(num(entry?.debitTotal)).toBe(31700);
    expect(num(entry?.creditTotal)).toBe(31700);
    const cash = rowsOf('Account').find(x => x.code === '1010');
    expect(num(cash?.balance)).toBeGreaterThanOrEqual(31700);
    expect(rowsOf('Notification').length).toBe(notesBefore + 2); // المزارع + المالية (إشعار المشتري صدر عند الإغلاق)
    expect(rowsOf('Notification').some(n => n.audience === 'farmer' && String(n.title).includes('تسوية'))).toBe(true);
  });

  it('عكس القيد يُنشئ قيدًا مرآة ويعيد الأرصدة إلى ما كانت عليه', () => {
    const cash = domainRepository.create('Account', { code: 'T' + suffix(), name: 'نقدية اختبار', type: 'أصول' }, finance);
    const revenue = domainRepository.create('Account', { code: 'R' + suffix(), name: 'إيراد اختبار', type: 'إيرادات' }, finance);
    const entry = domainRepository.create('JournalEntry', { date: '2026-09-06', description: 'قيد اختبار', source: 'يدوي', status: 'مرحّل' }, finance);
    domainRepository.create('JournalLine', { summary: 'مدين', entry: entry.id, account: cash.id, debit: 500, credit: 0 }, finance);
    domainRepository.create('JournalLine', { summary: 'دائن', entry: entry.id, account: revenue.id, debit: 0, credit: 500 }, finance);
    expect(num(domainRepository.get('Account', cash.id, admin).balance)).toBe(500);
    expect(num(domainRepository.get('Account', revenue.id, admin).balance)).toBe(500);
    expect(() => move('JournalEntry', entry.id, 'معكوس', farmer)).toThrow(); // المزارع لا يعكس القيود
    move('JournalEntry', entry.id, 'معكوس', finance);
    const mirror = rowsOf('JournalEntry').find(e => e.source === 'عكس' && String(e.description).includes(String(entry.number)));
    expect(mirror).toBeTruthy();
    expect(num(mirror?.debitTotal)).toBe(500);
    expect(num(domainRepository.get('Account', cash.id, admin).balance)).toBe(0);
    expect(num(domainRepository.get('Account', revenue.id, admin).balance)).toBe(0);
  });

  it('المهام: تسليم الدليل يتطلب صورة، التصعيد يرفع المستوى ويُنشئ إشعارًا، والتأكيد للمزارع لا للعامل', () => {
    const f = farm();
    const member = domainRepository.create('FarmMember', { memberName: 'عامل' + suffix(), farm: f.id, memberRole: 'عامل', status: 'نشط' }, farmer);
    const task = domainRepository.create('Task', { title: 'مهمة' + suffix(), farm: f.id, assignee: member.id, dueDate: '2026-09-01', priority: 'مهمة', status: 'DORMANT' }, farmer);
    move('Task', task.id, 'ACTIVE', farmer);
    expect(() => move('Task', task.id, 'AWAITING_CONFIRMATION', worker)).toThrow(/evidence/u);
    const notesBefore = rowsOf('Notification').length;
    move('Task', task.id, 'OVERDUE', farmer);
    expect(num(domainRepository.get('Task', task.id, admin).escalationLevel)).toBe(1);
    expect(rowsOf('Notification').length).toBe(notesBefore + 1);
    const withEvidence = domainRepository.update('Task', task.id, { evidence: IMG, evidenceNote: 'تم' }, num(domainRepository.get('Task', task.id, admin).version), worker);
    expect(withEvidence.evidence).toBe(IMG);
    const submitted = move('Task', task.id, 'AWAITING_CONFIRMATION', worker);
    expect(String(submitted.submittedAt)).toMatch(/^\d{4}/u);
    expect(() => move('Task', task.id, 'COMPLETED', worker)).toThrow();
    const done = move('Task', task.id, 'COMPLETED', farmer);
    expect(done.status).toBe('COMPLETED');
    expect(String(done.completedAt)).toMatch(/^\d{4}/u);
  });

  it('الذكاء الزراعي: تشبّع السوق للصنف يُحسب من الخطط الجارية مرجّحة بالثقة، والتوصية تتغير معه', () => {
    const f = farm();
    const before = rowsOf('GreenhousePlan').filter(p => p.variety === 'فلفل' && ['نمو', 'حصاد', 'مخطط'].includes(String(p.stage))).reduce((s, p) => s + num(p.expectedYieldKg) * (num(p.confidence) > 0 ? num(p.confidence) / 100 : 1), 0);
    const plan = domainRepository.create('GreenhousePlan', { title: 'فلفل' + suffix(), farm: f.id, variety: 'فلفل', plantedOn: '2026-09-01', expectedYieldKg: 20000, confidence: 50, stage: 'مخطط' }, farmer);
    const expected = Math.round((before + 10000) / 40000 * 1000) / 10;
    expect(num(domainRepository.get('GreenhousePlan', plan.id, admin).saturation)).toBe(expected);
    const big = domainRepository.create('GreenhousePlan', { title: 'فلفل كبير' + suffix(), farm: f.id, variety: 'فلفل', plantedOn: '2026-09-01', expectedYieldKg: 40000, confidence: 100, stage: 'نمو' }, farmer);
    expect(num(domainRepository.get('GreenhousePlan', big.id, admin).saturation)).toBeGreaterThanOrEqual(100);
    expect(String(domainRepository.get('GreenhousePlan', plan.id, admin).advice)).toMatch(/مشبّع/u);
  });
});
