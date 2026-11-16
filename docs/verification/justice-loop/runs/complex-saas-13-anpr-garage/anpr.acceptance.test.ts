// ANPR Garage 验收测试 —— 请求原句的可执行判据。
import { afterEach, beforeEach, describe, expect, it } from 'vitest';
import { domainRepository } from './repository';
import { domainDatabase } from './database';
import { parkingFee } from './business-rules';
import type { DomainActor } from './types';

const admin: DomainActor = { id: 'acc-admin', role: 'admin' };
const rowsOf = (entity: string) => (domainDatabase.prepare('SELECT id, data FROM manus_records WHERE entity = ?').all(entity) as { id: string; data: string }[])
  .map(row => ({ id: row.id, ...(JSON.parse(row.data) as Record<string, unknown>) }));
const v = (row: { version?: unknown }) => row.version as unknown as number;
const closeShifts = () => { for (const row of rowsOf('Shift').filter(r => r.status === '进行中')) domainDatabase.prepare('UPDATE manus_records SET data = ? WHERE entity = ? AND id = ?').run(JSON.stringify({ ...row, id: undefined, status: '已结束' }), 'Shift', row.id); };
const vehicleType = () => domainRepository.create('VehicleType', { label: '测试车型', code: 'F1', hourlyPrice: 2, dailyPrice: 12, washPrice: 10, chargePrice: 6, toleranceMinutes: 4 }, admin);
const plate = (over: Record<string, unknown> = {}) => domainRepository.create('Plate', { plate: 'AB123CD', vehicleType: vehicleType().id, authorization: '无', ...over }, admin);
const entry = (p: string, minutesAgo: number) => domainRepository.create('Passage', { plate: p, entryAt: new Date(Date.now() - minutesAgo * 60000).toISOString(), status: '在场' }, admin);

describe('anpr acceptance', () => {
  beforeEach(() => { domainDatabase.exec('SAVEPOINT acceptance'); closeShifts(); });
  afterEach(() => { domainDatabase.exec('ROLLBACK TO acceptance'); domainDatabase.exec('RELEASE acceptance'); });

  it('pricing: tolerance 4 minutes is free, hours round up, over 5 hours charges the daily price', () => {
    const type = { hourlyPrice: 2, dailyPrice: 12, toleranceMinutes: 4 };
    expect(parkingFee(3, type)).toBe(0); expect(parkingFee(5, type)).toBe(2); expect(parkingFee(61, type)).toBe(4);
    expect(parkingFee(300, type)).toBe(10); expect(parkingFee(301, type)).toBe(12);
  });

  it('exit stamps the duration and amount; an authorised or subscribed plate leaves for free; one open passage per plate', () => {
    const p = plate(); const passage = entry(p.id, 125);
    expect(() => entry(p.id, 10)).toThrow();
    const billed = domainRepository.transition('Passage', passage.id, '待付款', v(passage), admin);
    const stored = rowsOf('Passage').find(row => row.id === passage.id);
    expect(stored?.status).toBe('待付款'); expect(stored?.durationMinutes).toBeGreaterThanOrEqual(124); expect(stored?.amount).toBe(6);
    expect(billed.status).toBe('待付款');
    const resident = plate({ plate: 'RS111RS', authorization: 'Residente' }); const free = entry(resident.id, 200);
    domainRepository.transition('Passage', free.id, '待付款', v(free), admin);
    expect(rowsOf('Passage').find(row => row.id === free.id)?.status).toBe('免费放行');
  });

  it('paying with a prepaid card deducts res1 and refuses when the balance is short; low balance flags the card; cash lands in the open shift', () => {
    const operator = domainRepository.create('Operator', { name: '测试操作员', loginCode: 'OP999', status: '在职' }, admin);
    const shift = domainRepository.create('Shift', { operator: operator.id, startedAt: new Date().toISOString(), status: '进行中' }, admin);
    const p = plate(); const card = domainRepository.create('PrepaidCard', { cardNo: 'TP000999', holder: '测试持卡人', plate: p.id, status: '正常', issuedOn: '2026-09-01' }, admin);
    expect(card.balance).toBe(0); expect(card.status).toBe('余额不足');
    const topUp = domainRepository.create('TopUp', { card: card.id, amount: 10, method: '现金', paidAt: new Date().toISOString() }, admin);
    expect(topUp.balanceAfter).toBe(10); expect(rowsOf('PrepaidCard').find(row => row.id === card.id)?.status).toBe('余额不足');
    const passage = entry(p.id, 125); const billed = domainRepository.transition('Passage', passage.id, '待付款', v(passage), admin); // 6 €
    const paid = domainRepository.transition('Passage', passage.id, '已支付', v(billed), admin, { paymentMethod: '预付卡' });
    expect(paid.status).toBe('已支付');
    expect(rowsOf('PrepaidCard').find(row => row.id === card.id)?.balance).toBe(4);
    expect(rowsOf('PrepaidCard').find(row => row.id === card.id)?.status).toBe('余额不足');
    const second = entry(p.id, 400); const billed2 = domainRepository.transition('Passage', second.id, '待付款', v(second), admin); // 12 €
    expect(() => domainRepository.transition('Passage', second.id, '已支付', v(billed2), admin, { paymentMethod: '预付卡' })).toThrow();
    domainRepository.transition('Passage', second.id, '已支付', v(billed2), admin, { paymentMethod: '现金' });
    const closed = domainRepository.transition('Shift', shift.id, '已结束', v(domainRepository.get('Shift', shift.id, admin)), admin);
    const summary = rowsOf('Shift').find(row => row.id === closed.id);
    expect(summary?.cashTotal).toBe(12); expect(summary?.prepaidUsedTotal).toBe(6); expect(summary?.topUpTotal).toBe(10);
    expect(String(summary?.summary)).toContain('Utilizzo tess.prep');
  });

  it('one main ticket per passage, ticket amount copied from the passage; cancelling a wash removes its surcharge', () => {
    const p = plate(); const passage = entry(p.id, 70);
    const wash = domainRepository.create('CarWash', { plate: p.id, passage: passage.id, service: '外部洗车', accessory: '内饰清洁', status: '已登记' }, admin);
    expect(wash.amount).toBe(15);
    const billed = domainRepository.transition('Passage', passage.id, '待付款', v(passage), admin);
    expect(rowsOf('Passage').find(row => row.id === passage.id)?.amount).toBe(4 + 15);
    const ticket = domainRepository.create('Ticket', { plate: p.id, passage: passage.id, kind: '主票', um: '€' }, admin);
    expect(ticket.amount).toBe(19); expect(typeof ticket.printedAt).toBe('string');
    expect(() => domainRepository.create('Ticket', { plate: p.id, passage: passage.id, kind: '主票', um: '€' }, admin)).toThrow();
    domainRepository.transition('CarWash', wash.id, '已取消', v(wash), admin);
    expect(rowsOf('Passage').find(row => row.id === passage.id)?.amount).toBe(4);
    void billed;
  });
});
