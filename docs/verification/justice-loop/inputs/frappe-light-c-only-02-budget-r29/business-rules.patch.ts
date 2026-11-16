
// ---------------------------------------------------------------------------------
// Budget App — what the contract cannot say on its own:
//  • bill order: "Evry 2nd.Wed" first, then by due date ascending, undated last — kept in `sortKey`
//    so every surface (list, calendar, reminders) orders the same way and a new bill lands in place;
//  • ticking a bill stamps the moment and marks it paid; "reset for a new month" clears every tick
//    box and timestamp and records the reset date on the settings profile;
//  • a transaction against a planned bill recalculates that bill's actual amount and flags it
//    overspent once it passes the threshold in Settings (percent of expected, or fixed amount over),
//    writing one Overspent alert per bill per day (never twice for the same bill/date);
//  • alerts are deduped on kind + bill + date, and carry the moment they were sent.
// ---------------------------------------------------------------------------------
type Row = { id: string; version: number } & Record<string, unknown>;
function rowsOf(entity: string): Row[] {
  const rows = domainDatabase.prepare('SELECT id, version, data FROM manus_records WHERE entity = ?').all(entity) as readonly { id: string; version: number; data: string }[];
  return rows.map(row => ({ id: row.id, version: row.version, ...(JSON.parse(row.data) as Record<string, unknown>) }));
}
function findRow(entity: string, reference: unknown, primaryField: string): Row | null {
  const key = String(reference ?? '').trim();
  if (!key) return null;
  return rowsOf(entity).find(row => row.id === key || String(row[primaryField] ?? '') === key) ?? null;
}
const refEq = (value: unknown, row: Row | null, identity: string) => !!row && (value === row.id || value === row[identity]);
function stamp(entity: string, id: string, values: Record<string, unknown>): void {
  const keys = Object.keys(values); if (keys.length === 0) return;
  const sets = keys.map(key => `'$.${key}', json(?)`).join(', ');
  domainDatabase.prepare(`UPDATE manus_records SET data = json_set(data, ${sets}) WHERE entity = ? AND id = ?`).run(...keys.map(key => JSON.stringify(values[key] ?? null)), entity, id);
}
function insertRow(entity: string, actor: DomainActor, values: Record<string, unknown>): string {
  const id = randomUUID(); const now = Date.now();
  domainDatabase.prepare('INSERT INTO manus_records (entity, id, owner_id, tenant_id, version, data, created_at, updated_at) VALUES (?, ?, ?, NULL, 1, ?, ?, ?)').run(entity, id, actor.id, JSON.stringify(values), now, now);
  return id;
}
const num = (value: unknown): number => { const n = Number(value ?? 0); return Number.isFinite(n) ? n : 0; };
const round2 = (value: number): number => Math.round(value * 100) / 100;
const today = (): string => new Date().toISOString().slice(0, 10);
// The order the request spells out: "Evry 2nd.Wed" first, then due date ascending, undated last.
const FIRST_FREQUENCY = 'Evry 2nd.Wed';
function sortKeyFor(values: Record<string, unknown>): string {
  const first = String(values.frequency ?? '') === FIRST_FREQUENCY ? '0' : '1';
  const due = String(values.dueDate ?? '').slice(0, 10) || '9999-12-31';
  return `${first}|${due}|${String(values.name ?? '')}`;
}
function settings(): Row | null { return rowsOf('Setting')[0] ?? null; }
function overspendLimit(expected: number): number {
  const config = settings();
  if (!config) return expected;
  const value = num(config.overspendValue);
  return String(config.overspendMode) === 'Fixed amount over' ? expected + value : expected * (1 + value / 100);
}
function billActual(bill: Row): number {
  return round2(rowsOf('Transaction').filter(row => refEq(row.plannedBill, bill, 'name') && String(row.kind) !== 'Income').reduce((acc, row) => acc + num(row.amount), 0));
}
function alertOnce(actor: DomainActor, kind: string, bill: Row | null, forDate: string, subject: string, body: string): boolean {
  const dedupeKey = `${kind}|${bill ? String(bill.name) : 'none'}|${forDate}`;
  if (rowsOf('AlertRecord').some(row => String(row.dedupeKey) === dedupeKey)) return false;
  insertRow('AlertRecord', actor, { subject, kind, plannedBill: bill?.id ?? null, recipient: String(settings()?.alertRecipient ?? 'owner@budget.example.test'), forDate, body, dedupeKey, status: 'sent', sentAt: new Date().toISOString() });
  return true;
}
function refreshBill(bill: Row, actor: DomainActor): void {
  const actual = billActual(bill);
  const expected = num(bill.expectedAmount);
  const limit = overspendLimit(expected);
  if (actual > limit && String(bill.status) !== 'overspent') {
    stamp('PlannedBill', bill.id, { status: 'overspent' });
    alertOnce(actor, 'Overspent', bill, today(), `Overspent: ${String(bill.name)}`, `Expected ${expected.toFixed(2)}, actual ${actual.toFixed(2)} — past the ${String(settings()?.overspendMode ?? 'threshold')} limit of ${limit.toFixed(2)}.`);
  }
}

export const businessRules: BusinessRules = {
  beforeCreate(input, context) {
    if (context.entity === 'PlannedBill') {
      const category = findRow('Category', input.category, 'name');
      const config = settings();
      return { ...input, ...(category ? { category: category.id } : {}), reminderDays: input.reminderDays ?? num(config?.defaultReminderDays) ?? 3, status: input.status ?? 'planned', checked: input.checked === true, sortKey: sortKeyFor(input) };
    }
    if (context.entity === 'Transaction') {
      if (num(input.amount) <= 0) throw new DomainRepositoryError('BAD_REQUEST', 'A transaction amount must be greater than zero.');
      const date = String(input.date ?? '').slice(0, 10) || today();
      const bill = findRow('PlannedBill', input.plannedBill, 'name');
      const category = findRow('Category', input.category, 'name') ?? (bill ? findRow('Category', bill.category, 'name') : null);
      return { ...input, date, ...(bill ? { plannedBill: bill.id } : {}), ...(category ? { category: category.id } : {}) };
    }
    if (context.entity === 'AlertRecord') {
      const bill = findRow('PlannedBill', input.plannedBill, 'name');
      const forDate = String(input.forDate ?? '').slice(0, 10) || today();
      const dedupeKey = String(input.dedupeKey ?? '') || `${String(input.kind)}|${bill ? String(bill.name) : 'none'}|${forDate}`;
      if (rowsOf('AlertRecord').some(row => String(row.dedupeKey) === dedupeKey)) {
        throw new DomainRepositoryError('CONFLICT', `An alert of this kind for this bill and date was already sent (${dedupeKey}).`);
      }
      return { ...input, ...(bill ? { plannedBill: bill.id } : {}), forDate, dedupeKey, status: input.status ?? 'sent', sentAt: input.sentAt ?? new Date().toISOString() };
    }
    if (context.entity === 'Setting' && rowsOf('Setting').some(row => String(row.name) === String(input.name))) {
      throw new DomainRepositoryError('CONFLICT', 'A settings profile with that name already exists.');
    }
    return undefined;
  },
  beforeUpdate(input, context) {
    if (context.entity === 'PlannedBill' && context.record) {
      const merged = { ...(context.record as unknown as Record<string, unknown>), ...input };
      const patch: Record<string, unknown> = { ...input, sortKey: sortKeyFor(merged) };
      // Ticking the box stamps the moment; clearing it removes the stamp.
      // 勾选即「本月已付」：时间戳 + 状态一起动，行级着色（colorField: status）于是把这一行连同
      // 时间戳画成绿色 —— 请求要的是「勾选后在该账单下方以亮绿色显示时间戳」。
      if (input.checked === true && context.record.checked !== true) { patch.checkedAt = new Date().toISOString(); if (String(context.record.status) !== 'overspent') patch.status = 'paid'; }
      if (input.checked === false) { patch.checkedAt = null; if (String(context.record.status) === 'paid') patch.status = 'planned'; }
      return patch;
    }
    return undefined;
  },
  afterCreate(record, context) {
    if (context.entity === 'Transaction') {
      const bill = findRow('PlannedBill', record.plannedBill, 'name');
      if (bill) refreshBill(bill, context.actor);
    }
    // 「Send test email」的工作流写一条 Test email 提醒；测试时间盖在设置档上。
    if (context.entity === 'AlertRecord' && String(record.kind) === 'Test email') {
      const config = settings();
      if (config) stamp('Setting', config.id, { lastTestedAt: new Date().toISOString() });
    }
  },
  afterUpdate(record, context) {
    if (context.entity === 'Transaction') {
      for (const bill of rowsOf('PlannedBill')) if (refEq(record.plannedBill, bill, 'name')) refreshBill(bill, context.actor);
    }
    if (context.entity === 'PlannedBill' && record.checked === true && !record.checkedAt) stamp('PlannedBill', record.id, { checkedAt: new Date().toISOString() });
    // 「Reset all tick boxes」是一次对**别的**行的扫描,工作流的 update_record 说不出来:
    // 它只能改被点的那一行(设置档),于是那一步在这里被读成「新的一个月开始了」。
    if (context.entity === 'Setting' && String(record.lastResetOn ?? '') !== today()) {
      const asked = (context.record as unknown as Row | undefined);
      if (asked && String(asked.name) === String(record.name) && String(asked.lastResetOn ?? '') === String(record.lastResetOn ?? '')) {
        for (const bill of rowsOf('PlannedBill')) stamp('PlannedBill', bill.id, { checked: false, checkedAt: null, status: String(bill.status) === 'paid' ? 'planned' : bill.status });
        stamp('Setting', record.id, { lastResetOn: today() });
      }
    }
    return undefined;
  },
  afterDelete(record, context) {
    if (context.entity === 'Transaction') { const bill = findRow('PlannedBill', record.plannedBill, 'name'); if (bill) refreshBill(bill, context.actor); }
  },
  afterTransition(record, context) {
    if (context.entity === 'PlannedBill' && context.to === 'paid') stamp('PlannedBill', record.id, { checked: true, checkedAt: new Date().toISOString() });
    if (context.entity === 'PlannedBill' && context.to === 'planned') stamp('PlannedBill', record.id, { checked: false, checkedAt: null });
  },
};
