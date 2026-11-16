// RoseSMS V2 验收测试 —— 请求原句的可执行判据。
import { afterEach, beforeEach, describe, expect, it } from 'vitest';
import { domainRepository } from './repository';
import { domainDatabase } from './database';
import type { DomainActor } from './types';

const admin: DomainActor = { id: 'acc-admin', role: 'admin' };
const rowsOf = (entity: string) => (domainDatabase.prepare('SELECT id, data FROM manus_records WHERE entity = ?').all(entity) as { id: string; data: string }[])
  .map(row => ({ id: row.id, ...(JSON.parse(row.data) as Record<string, unknown>) }));
const v = (row: { version?: unknown }) => row.version as unknown as number;
const customer = (over: Record<string, unknown> = {}) => domainRepository.create('Customer', { name: '测试用户', phone: '905426772513', creditLimit: 50, balance: 10, status: '已激活', ...over }, admin);

describe('rosesms acceptance', () => {
  beforeEach(() => { domainDatabase.exec('SAVEPOINT acceptance'); });
  afterEach(() => { domainDatabase.exec('ROLLBACK TO acceptance'); domainDatabase.exec('RELEASE acceptance'); });

  it('a user\'s balance cannot exceed the credit limit the admin defined — on create, on edit and on top-up', () => {
    expect(() => customer({ balance: 60 })).toThrow();
    const c = customer();
    expect(() => domainRepository.update('Customer', c.id, { balance: 51 }, v(c), admin)).toThrow();
    expect(() => domainRepository.create('CreditTransaction', { customer: c.id, kind: '充值', amount: 45 }, admin)).toThrow();
    const ok = domainRepository.create('CreditTransaction', { customer: c.id, kind: '充值', amount: 40 }, admin);
    expect(ok.balanceAfter).toBe(50);
    expect(rowsOf('Customer').find(row => row.id === c.id)?.balance).toBe(50);
  });

  it('composing shows characters, segments and credit cost; a 2-credit message must be confirmed before it can be sent', () => {
    const c = customer();
    const short = domainRepository.create('SmsMessage', { sender: c.id, recipient: '905426772513', content: 'RoseSMS test', status: '待确认' }, admin);
    expect(short.charCount).toBe(12); expect(short.segments).toBe(1); expect(short.creditCost).toBe(1); expect(short.confirmed).toBe(true);
    const long = domainRepository.create('SmsMessage', { sender: c.id, recipient: '905426772513', content: 'x'.repeat(200), status: '待确认' }, admin);
    expect(long.segments).toBe(2); expect(long.creditCost).toBe(2); expect(long.confirmed).toBe(false);
    expect(String(long.deliveryNote)).toContain('扣除 2 信用');
    expect(() => domainRepository.transition('SmsMessage', long.id, '已发送', v(long), admin)).toThrow();
    const confirmed = domainRepository.update('SmsMessage', long.id, { confirmed: true }, v(long), admin);
    const sent = domainRepository.transition('SmsMessage', long.id, '已发送', v(confirmed), admin);
    expect(sent.status).toBe('已发送');
    expect(rowsOf('Customer').find(row => row.id === c.id)?.balance).toBe(8);
    expect(rowsOf('CreditTransaction').some(row => row.message === long.id && row.kind === '扣除' && row.amount === 2)).toBe(true);
  });

  it('unicode content counts 70 characters per segment', () => {
    const c = customer();
    const zh = domainRepository.create('SmsMessage', { sender: c.id, recipient: '905426772513', content: '您好'.repeat(40), status: '待确认' }, admin);
    expect(zh.charCount).toBe(80); expect(zh.segments).toBe(2); expect(zh.creditCost).toBe(2);
  });

  it('sending with insufficient balance is refused and the message is parked as 余额不足; a deactivated user cannot send', () => {
    const c = customer({ balance: 1 });
    const msg = domainRepository.create('SmsMessage', { sender: c.id, recipient: '905426772513', content: 'y'.repeat(200), confirmed: true, status: '待确认' }, admin);
    expect(() => domainRepository.transition('SmsMessage', msg.id, '已发送', v(msg), admin)).toThrow();
    expect(rowsOf('SmsMessage').find(row => row.id === msg.id)?.status).toBe('余额不足');
    const off = customer({ name: '停用用户', status: '已停用' });
    expect(() => domainRepository.create('SmsMessage', { sender: off.id, recipient: '905426772513', content: 'hi', status: '待确认' }, admin)).toThrow();
  });
  it('the admin sees every user\'s report while a user sees only their own messages, balance and flows; deactivate and delete are admin operations', () => {
    const a = customer({ name: '甲用户', phone: '905426772513' }); const b = customer({ name: '乙用户', phone: '905321112233' });
    const mine = domainRepository.create('SmsMessage', { sender: a.id, recipient: '905426772513', content: 'mine', status: '待确认' }, admin);
    const theirs = domainRepository.create('SmsMessage', { sender: b.id, recipient: '905321112233', content: 'theirs', status: '待确认' }, admin);
    const me: DomainActor = { id: 'acc-a', role: 'user', subjectId: a.id, subjectEntity: 'Customer' };
    const adminReport = domainRepository.list('SmsMessage', admin).map(row => row.id);
    expect(adminReport).toEqual(expect.arrayContaining([mine.id, theirs.id]));
    const myReport = domainRepository.list('SmsMessage', me).map(row => row.id);
    expect(myReport).toContain(mine.id); expect(myReport).not.toContain(theirs.id);
    expect(() => domainRepository.get('SmsMessage', theirs.id, me)).toThrow();
    expect(domainRepository.list('Customer', me).map(row => row.id)).toEqual([a.id]);
    expect(domainRepository.list('CreditTransaction', me).every(row => row.customer === a.id)).toBe(true);
    const off = domainRepository.update('Customer', b.id, { status: '已停用' }, v(b), admin);
    expect(off.status).toBe('已停用');
    // 还被短信引用的用户不能删 —— 先删短信，再删用户。
    expect(() => domainRepository.remove('Customer', a.id, v(a), admin)).toThrow();
    domainRepository.remove('SmsMessage', mine.id, v(mine), admin);
    domainRepository.remove('Customer', a.id, v(a), admin);
    expect(() => domainRepository.get('Customer', a.id, admin)).toThrow();
  });
});
