// Crockpay 规则的验收测试:真跑仓储与钩子,断言写在读回来的记录上。
//
// 覆盖:创建请求即铸出 7 天 token 并发邮件+短信通知;「确认并支付」后钱包按优先级尝试、失效来源自动切换、
// 第一个可用来源成功 → 支付记录(含 payout 日期)+ 收据通知;全部失效 → 未支付 + 失败通知 + 可手动重试;
// 付款人关闭账户 → 通知经销商;没有退款边(已支付不可撤销)。
import { describe, expect, it } from 'vitest';
import { domainRepository } from './repository';
import type { DomainActor } from './types';

const admin: DomainActor = { id: 'crock-test-admin', role: 'admin' };
let seq = 0; const suffix = () => `${Date.now().toString(36)}${(seq += 1)}`;
const tenant = (name: string) => domainRepository.create('Tenant', { name, brandName: name, contactEmail: 'x@y.z', contactPhone: '123', status: '启用' }, admin);
const payer = (fullName: string, tenantId: string) => domainRepository.create('Payer', { fullName, firstName: 'A', lastName: 'B', vatNumber: `IT${suffix()}`, tenant: tenantId, accountStatus: '正常' }, admin);
const source = (payerId: string, label: string, priority: number, status: string) => domainRepository.create('PaymentSource', { label, payer: payerId, kind: 'Stripe 银行卡', priority, status }, admin);
const request = (tenantId: string, payerId: string, amount = 100) => domainRepository.create('PaymentRequest', { tenant: tenantId, payer: payerId, requestType: '普通', amount, dueDate: '2026-09-30', status: '待支付' }, admin);
const notes = (requestId: string) => domainRepository.list('NotificationLog', admin).filter(row => String(row.request) === requestId);
const pay = (id: string) => domainRepository.transition('PaymentRequest', id, '支付中', domainRepository.get('PaymentRequest', id, admin).version, admin);

describe('Crockpay 规则', () => {
  it('创建请求铸出 7 天有效的支付链接 token,并向付款人发邮件与短信', () => {
    const t = tenant(`经销商-${suffix()}`); const p = payer(`付款人-${suffix()}`, t.id);
    const r = request(t.id, p.id);
    expect(String(r.payLinkToken)).toMatch(/^[0-9a-f]{24}$/);
    const days = (new Date(String(r.linkExpiresAt)).getTime() - Date.now()) / 86400000;
    expect(days).toBeGreaterThan(6.9); expect(days).toBeLessThanOrEqual(7.01);
    const channels = new Set(notes(r.id).map(n => String(n.channel)));
    expect(channels.has('邮件') && channels.has('短信') && channels.size === 2).toBe(true);
  });

  it('钱包按优先级尝试:失效的第一来源被跳过,第二来源成功,生成收据与 payout 日期,发收据通知', () => {
    const t = tenant(`经销商-${suffix()}`); const p = payer(`付款人-${suffix()}`, t.id);
    source(p.id, '过期的卡', 1, '失效'); source(p.id, 'PayPal 备用', 2, '启用');
    const r = request(t.id, p.id, 250);
    pay(r.id);
    const after = domainRepository.get('PaymentRequest', r.id, admin);
    expect(after.status).toBe('已支付');
    expect(String(after.paymentReference)).toMatch(/^PAY-\d{8}-[0-9A-F]{6}$/);
    expect(String(after.attemptLog)).toMatch(/优先级 1 过期的卡：失败（来源失效），自动切换/);
    expect(String(after.attemptLog)).toMatch(/优先级 2 PayPal 备用：成功/);
    const records = domainRepository.list('PaymentRecord', admin).filter(row => String(row.request) === r.id);
    expect(records).toHaveLength(1);
    expect(Number(records[0].amount)).toBe(250);
    expect(String(records[0].payoutDate)).toMatch(/^\d{4}-\d{2}-\d{2}$/);
    expect(notes(r.id).some(n => /收据/.test(String(n.title)))).toBe(true);
  });

  it('全部来源失效 → 未支付并通知;重新验证来源后手动重试即成功;已支付没有退款边', () => {
    const t = tenant(`经销商-${suffix()}`); const p = payer(`付款人-${suffix()}`, t.id);
    const dead = source(p.id, '失效卡', 1, '失效');
    const r = request(t.id, p.id, 80);
    pay(r.id);
    const failed = domainRepository.get('PaymentRequest', r.id, admin);
    expect(failed.status).toBe('未支付');
    expect(notes(r.id).some(n => /支付失败/.test(String(n.title)))).toBe(true);
    expect(domainRepository.list('PaymentRecord', admin).filter(row => String(row.request) === r.id)).toHaveLength(0);
    domainRepository.transition('PaymentSource', dead.id, '启用', domainRepository.get('PaymentSource', dead.id, admin).version, admin);
    domainRepository.transition('PaymentRequest', r.id, '支付中', domainRepository.get('PaymentRequest', r.id, admin).version, admin);
    const retried = domainRepository.get('PaymentRequest', r.id, admin);
    expect(retried.status).toBe('已支付');
    expect(domainRepository.permissions('PaymentRequest', admin).transitions?.filter?.((edge: { to?: string }) => /退款|refund/i.test(String(edge.to))) ?? []).toHaveLength(0);
  });

  it('付款人关闭账户(即时或延迟)后通知经销商', () => {
    const t = tenant(`经销商-${suffix()}`); const p = payer(`付款人-${suffix()}`, t.id);
    const before = domainRepository.list('NotificationLog', admin).filter(row => String(row.payer) === p.id).length;
    domainRepository.transition('Payer', p.id, '已关闭', domainRepository.get('Payer', p.id, admin).version, admin);
    const after = domainRepository.list('NotificationLog', admin).filter(row => String(row.payer) === p.id);
    expect(after.length).toBe(before + 1);
    expect(String(after.at(-1)?.title)).toMatch(/已关闭账户/);
    expect(String(after.at(-1)?.tenant)).toBe(t.id);
    expect(String(after.at(-1)?.body)).toMatch(/已支付的款项不可撤销/);
  });
});
