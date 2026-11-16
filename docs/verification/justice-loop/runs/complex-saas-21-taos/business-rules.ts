// TAOS — قواعد لا يعبّر عنها العقد:
//   1. عند نجاح الدفعة يُنقل الحجز من «بانتظار الدفع» إلى «مدفوع» تلقائيًا، وتُحتسب العمولات: نسبة الوكالة من Tenant.commissionRate،
//      ونسبة الوكيل الفرعي (إن كان الوكيل المسؤول وكيلًا فرعيًا) 40% من عمولة الوكالة، والمنصة 2%.
//   2. عند إرسال الحجز للدفع يُستحق تأكيده خلال 24 ساعة (SLA) وتُنشأ مهمة تشغيلية في الطابور.
//   3. كل تغيير حالة على الحجز/الدفعة/الاشتراك يُسجَّل في سجل التدقيق.
//   4. المبلغ بالجنيه السوداني يُشتق من الدولار بسعر 600 عند غيابه.
//   5. مهام تجاوزت SLA تُعلَّم «متأخرة» يوميًا، واشتراكات تجاوزت موعد التجديد تُعلَّم «متأخر السداد».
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
function addRow(entity: string, data: Record<string, unknown>, actor: DomainActor, tenantId?: string): Row { const id = randomUUID(); const now = Date.now(); insertRow.run(entity, id, actor.id, tenantId ?? actor.tenantId ?? null, JSON.stringify(data), now, now); return { id, ...data }; }
const text = (value: unknown): string => (typeof value === 'string' ? value.trim() : '');
const num = (value: unknown): number => (typeof value === 'number' ? value : Number(value) || 0);
const SDG_PER_USD = 600;
const SLA_HOURS = 24;

function audit(actor: DomainActor, entity: string, record: Row, action: string, summary: string, details: string): void {
  addRow('AuditLog', { summary, tenant: text(record.tenant) || undefined, actorRole: actor.role, action, entityName: entity, occurredAt: new Date().toISOString(), details }, actor, text(record.tenant) || undefined);
}

function splitCommissions(booking: Row, actor: DomainActor): void {
  if (rowsOf('Commission').some(row => row.booking === booking.id || row.booking === booking.code)) return;
  const tenant = relatedRow('Tenant', booking.tenant, 'name');
  const total = num(booking.totalAmount);
  const agencyRate = Math.min(Math.max(num(tenant?.commissionRate) || 10, 1), 20);
  const agencyAmount = Math.round(total * agencyRate) / 100;
  const base = { booking: booking.id, tenant: booking.tenant, status: 'مستحقة' };
  addRow('Commission', { ...base, level: 'الوكالة', rate: agencyRate, amountUsd: agencyAmount }, actor, text(booking.tenant));
  const agent = relatedRow('Staff', booking.agent, 'name');
  if (agent && text(agent.role) === 'subagent') {
    addRow('Commission', { ...base, beneficiary: agent.id, level: 'وكيل فرعي', rate: Math.round(agencyRate * 40) / 100, amountUsd: Math.round(agencyAmount * 40) / 100 }, actor, text(booking.tenant));
  }
  addRow('Commission', { ...base, level: 'المنصة', rate: 2, amountUsd: Math.round(total * 2) / 100 }, actor, text(booking.tenant));
}

export const businessRules: BusinessRules = {
  scheduledJobs: [
    { id: 'sla-breach', dailyAt: '00:15', timezone: 'Africa/Khartoum', entity: 'Task',
      where: [{ field: 'dueAt', operator: 'dateBeforeToday' }, { field: 'status', operator: 'notIn', values: ['منجزة', 'متأخرة'] }],
      set: { status: 'متأخرة' }, auditAction: 'sla_breached' },
    { id: 'subscription-past-due', dailyAt: '00:30', timezone: 'Africa/Khartoum', entity: 'Subscription',
      where: [{ field: 'renewsOn', operator: 'dateBeforeToday' }, { field: 'status', operator: 'notIn', values: ['متأخر السداد', 'منتهٍ', 'تجريبي'] }],
      set: { status: 'متأخر السداد' }, auditAction: 'subscription_past_due' },
  ],
  beforeCreate(input, context) {
    if (context.entity === 'Booking') {
      const due = new Date(Date.now() + SLA_HOURS * 3600e3).toISOString();
      return { ...input, slaDueAt: text(input.slaDueAt) || due, currency: text(input.currency) || 'USD' };
    }
    if (context.entity === 'Payment') {
      const usd = num(input.amountUsd);
      return { ...input, amountSdg: input.amountSdg === undefined || input.amountSdg === null || input.amountSdg === '' ? Math.round(usd * SDG_PER_USD) : input.amountSdg };
    }
    return input;
  },
  afterCreate(record, context) {
    if (context.entity === 'Payment') {
      const booking = relatedRow('Booking', record.booking, 'code');
      if (booking) audit(context.actor, 'دفعة', record as Row, 'إنشاء', `دفعة ${text(record.reference)} عبر ${text(record.gateway)} للحجز ${text(booking.code)}`, `المبلغ ${num(record.amountUsd)} USD`);
    }
  },
  beforeTransition(context) {
    if (context.entity === 'Booking' && context.to === 'مدفوع') {
      const booking = context.record as Row | undefined;
      const paid = rowsOf('Payment').filter(row => (row.booking === booking?.id || row.booking === booking?.code) && text(row.status) === 'ناجحة').reduce((sum, row) => sum + num(row.amountUsd), 0);
      if (booking && paid + 0.005 < num(booking.totalAmount)) {
        throw new DomainRepositoryError('INVALID_ARGUMENT', `لا يمكن اعتبار الحجز مدفوعًا: المدفوع ${paid} USD من أصل ${num(booking.totalAmount)} USD.`);
      }
    }
    if (context.entity === 'Booking' && context.to === 'مؤكد') {
      const booking = context.record as Row | undefined;
      const flight = booking ? relatedRow('Flight', booking.flight, 'flightNo') : null;
      if (flight && text(flight.status) === 'ملغاة') throw new DomainRepositoryError('INVALID_ARGUMENT', 'لا يمكن تأكيد حجز على رحلة ملغاة.');
    }
  },
  afterTransition(record, context) {
    const row = record as Row;
    if (context.entity === 'Booking') {
      audit(context.actor, 'حجز', row, 'تغيير حالة', `الحجز ${text(row.code)} → ${text(row.status)}`, `من ${text(context.record?.status)} إلى ${text(row.status)}`);
      if (text(row.status) === 'بانتظار الدفع') {
        const due = new Date(Date.now() + SLA_HOURS * 3600e3).toISOString();
        saveRow('Booking', { ...row, slaDueAt: due });
        addRow('Task', { title: `تأكيد الحجز ${text(row.code)} قبل انتهاء SLA`, tenant: row.tenant, booking: row.id, assignee: row.agent || undefined, priority: 'عاجلة', dueAt: due, status: 'في الطابور', description: 'حجز بانتظار الدفع؛ يجب التأكيد خلال 24 ساعة من الإرسال للدفع.' }, context.actor, text(row.tenant));
      }
      if (text(row.status) === 'مدفوع') splitCommissions(row, context.actor);
      if (text(row.status) === 'مؤكد' || text(row.status) === 'ملغي') {
        for (const task of rowsOf('Task')) {
          if ((task.booking === row.id || task.booking === row.code) && ['في الطابور', 'قيد التنفيذ', 'متأخرة'].includes(text(task.status))) saveRow('Task', { ...task, status: 'منجزة' });
        }
      }
    }
    if (context.entity === 'Payment') {
      audit(context.actor, 'دفعة', row, 'تغيير حالة', `الدفعة ${text(row.reference)} → ${text(row.status)}`, `بوابة ${text(row.gateway)} · ${num(row.amountUsd)} USD`);
      if (text(row.status) === 'ناجحة') {
        const booking = relatedRow('Booking', row.booking, 'code');
        if (booking && text(booking.status) === 'بانتظار الدفع') {
          const paid = rowsOf('Payment').filter(p => (p.booking === booking.id || p.booking === booking.code) && text(p.status) === 'ناجحة').reduce((sum, p) => sum + num(p.amountUsd), 0);
          if (paid + 0.005 >= num(booking.totalAmount)) {
            saveRow('Booking', { ...booking, status: 'مدفوع', paidAt: new Date().toISOString() });
            splitCommissions({ ...booking, status: 'مدفوع' }, context.actor);
            audit(context.actor, 'حجز', booking, 'تغيير حالة', `الحجز ${text(booking.code)} → مدفوع (تلقائيًا بعد نجاح الدفع)`, `المدفوع ${paid} USD`);
          }
        }
      }
    }
    if (context.entity === 'Subscription') {
      audit(context.actor, 'اشتراك', row, 'تغيير حالة', `الاشتراك ${text(row.code)} → ${text(row.status)}`, `الوكالة ${text(row.tenant)}`);
    }
  },
};
export default businessRules;
