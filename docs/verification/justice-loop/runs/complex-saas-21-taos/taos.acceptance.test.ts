// TAOS — اختبارات القبول: جمل المتطلبات كقواعد قابلة للتنفيذ.
import { afterEach, beforeEach, describe, expect, it } from 'vitest';
import { domainRepository } from './repository';
import { domainDatabase } from './database';
import type { DomainActor } from './types';

const admin: DomainActor = { id: 'acc-admin', role: 'superadmin' };
const rowsOf = (entity: string) => (domainDatabase.prepare('SELECT id, data FROM manus_records WHERE entity = ?').all(entity) as { id: string; data: string }[])
  .map(row => ({ id: row.id, ...(JSON.parse(row.data) as Record<string, unknown>) }));
const v = (row: { version?: unknown }) => row.version as unknown as number;

describe('taos acceptance', () => {
  beforeEach(() => { domainDatabase.exec('SAVEPOINT acceptance'); });
  afterEach(() => { domainDatabase.exec('ROLLBACK TO acceptance'); domainDatabase.exec('RELEASE acceptance'); });

  function fixture() {
    const tenant = domainRepository.create('Tenant', { name: 'وكالة الاختبار', code: 'AG-999', country: 'السودان', status: 'نشطة', commissionRate: 10 }, admin);
    const agent = domainRepository.create('Staff', { name: 'وكيل فرعي للاختبار', tenant: tenant.id, role: 'subagent', active: true }, admin);
    const customer = domainRepository.create('Customer', { name: 'عميل الاختبار', tenant: tenant.id }, admin);
    const booking = domainRepository.create('Booking', { tenant: tenant.id, customer: customer.id, agent: agent.id, kind: 'طيران', travelDate: '2026-10-10', passengers: 1, totalAmount: 1000, currency: 'USD', status: 'مسودة' }, admin);
    return { tenant, agent, customer, booking };
  }

  it('sending a booking for payment opens a 24h SLA and queues an operations task', () => {
    const { booking } = fixture();
    const sent = domainRepository.transition('Booking', booking.id, 'بانتظار الدفع', v(booking), admin);
    expect(sent.status).toBe('بانتظار الدفع');
    const task = rowsOf('Task').find(row => row.booking === booking.id);
    expect(task).toBeTruthy();
    expect(task!.status).toBe('في الطابور');
    const due = Date.parse(String(rowsOf('Booking').find(row => row.id === booking.id)?.slaDueAt));
    expect(due - Date.now()).toBeGreaterThan(23 * 3600e3);
  });

  it('a successful gateway payment moves the booking to paid and splits commissions: agency 10%, sub-agent 40% of it, platform 2%', () => {
    const { booking, tenant } = fixture();
    domainRepository.transition('Booking', booking.id, 'بانتظار الدفع', v(booking), admin);
    const payment = domainRepository.create('Payment', { booking: booking.id, tenant: tenant.id, gateway: 'Stripe', amountUsd: 1000, status: 'معلقة' }, admin);
    expect(payment.amountSdg).toBe(600000);
    domainRepository.transition('Payment', payment.id, 'ناجحة', v(payment), admin);
    const paid = rowsOf('Booking').find(row => row.id === booking.id)!;
    expect(paid.status).toBe('مدفوع');
    const commissions = rowsOf('Commission').filter(row => row.booking === booking.id);
    const byLevel = Object.fromEntries(commissions.map(row => [row.level, row.amountUsd]));
    expect(byLevel['الوكالة']).toBe(100);
    expect(byLevel['وكيل فرعي']).toBe(40);
    expect(byLevel['المنصة']).toBe(20);
    expect(rowsOf('AuditLog').some(row => String(row.summary).includes('مدفوع'))).toBe(true);
  });

  it('a booking cannot be marked paid by hand while the gateway has not settled the full amount', () => {
    const { booking, tenant } = fixture();
    domainRepository.transition('Booking', booking.id, 'بانتظار الدفع', v(booking), admin);
    domainRepository.create('Payment', { booking: booking.id, tenant: tenant.id, gateway: 'Bankak', amountUsd: 400, status: 'ناجحة' }, admin);
    const current = rowsOf('Booking').find(row => row.id === booking.id)!;
    expect(() => domainRepository.transition('Booking', booking.id, 'مدفوع', v(current), admin)).toThrow();
  });

  it('a booking on a cancelled flight cannot be confirmed', () => {
    const { booking, tenant } = fixture();
    const flight = domainRepository.create('Flight', { flightNo: 'XX999', airline: 'فلاي دبي', origin: 'دبي', destination: 'الخرطوم', departureAt: '2026-10-10T08:00:00.000Z', cabin: 'سياحية', fareUsd: 300, status: 'ملغاة' }, admin);
    const updated = domainRepository.update('Booking', booking.id, { flight: flight.id }, v(booking), admin);
    domainRepository.transition('Booking', booking.id, 'بانتظار الدفع', v(updated), admin);
    const payment = domainRepository.create('Payment', { booking: booking.id, tenant: tenant.id, gateway: 'Stripe', amountUsd: 1000, status: 'معلقة' }, admin);
    domainRepository.transition('Payment', payment.id, 'ناجحة', v(payment), admin);
    const paid = rowsOf('Booking').find(row => row.id === booking.id)!;
    expect(paid.status).toBe('مدفوع');
    expect(() => domainRepository.transition('Booking', booking.id, 'مؤكد', v(paid), admin)).toThrow();
  });
});
