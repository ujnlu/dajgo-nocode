import { afterEach, beforeEach, describe, expect, it } from 'vitest';
import { domainRepository } from './repository';
import { domainDatabase } from './database';
import type { DomainActor } from './types';

const admin: DomainActor = { id: 'probe-admin', role: 'admin' };
const read = (entity: string, id: string) => domainRepository.get(entity, id, admin) as Record<string, unknown>;
const rows = (entity: string) => domainRepository.list(entity, admin) as Record<string, unknown>[];
const today = new Date().toISOString().slice(0, 10);

function dealer(suffix: string) {
  return domainRepository.create('Dealer', { name: `Rossi ${suffix}`, brand: `pagatu ${suffix}`, brandColor: '#4f46e5',
    contactEmail: `amministrazione+${suffix}@rossiauto.it`, contactPhone: '+39 06 1234 5601', role: 'dealer',
    feeRate: 5, status: '启用', joinedOn: '2026-01-15' }, admin);
}
function payer(host: { id: string }, suffix: string) {
  return domainRepository.create('Payer', { displayName: `Marco ${suffix}`, cognome: 'Rossi', nome: 'Marco',
    nomeSocieta: 'Rossi Impianti Srl', piva: `IT${String(1234567890 + suffix.charCodeAt(0)).padStart(11, '0')}`, email: `marco.${suffix}@rossiimpianti.it`,
    phone: '+39 348 555 01', role: 'payer', dealer: host.id, status: '活跃', registeredOn: '2026-02-01' }, admin);
}
function request(host: { id: string }, who: { id: string }, reference: string, type = '普通') {
  return domainRepository.create('PaymentRequest', { reference, dealer: host.id, payer: who.id, type, amount: 640,
    dueDate: '2026-09-30', linkExpiresOn: '2026-09-13', description: '9 月保养分摊', status: '待支付', createdOn: today }, admin);
}

describe('Crockpay — 钱包、关闭账户与多通道通知', () => {
  beforeEach(() => { domainDatabase.exec('SAVEPOINT crockpay'); });
  afterEach(() => { domainDatabase.exec('ROLLBACK TO SAVEPOINT crockpay'); domainDatabase.exec('RELEASE SAVEPOINT crockpay'); });

  it('钱包按优先级 1→2 尝试：第一条失败自动切换，成功后写 payout 日期，重复支付被拒', () => {
    const host = dealer('A'); const who = payer(host, 'A'); const asked = request(host, who, 'PR-T001', '分期');
    domainRepository.create('PaymentSource', { label: 'Visa •••• 4010', payer: who.id, kind: 'Stripe 银行卡', priority: 1, active: true, simulateFailure: true, addedOn: '2026-02-01' }, admin);
    domainRepository.create('PaymentSource', { label: 'PayPal · marco', payer: who.id, kind: 'PayPal', priority: 2, active: true, simulateFailure: false, addedOn: '2026-02-02' }, admin);
    const paid = domainRepository.create('Payment', { request: asked.id, payer: who.id, dealer: host.id, amount: 640, paidOn: today }, admin);
    const stored = read('Payment', paid.id);
    const attempts = String(stored.attempts ?? '');
    expect(attempts).toMatch(/优先级 1/u);          // 先试优先级 1
    expect(attempts).toMatch(/失败|切换/u);          // 它失败了
    expect(attempts).toMatch(/优先级 2/u);          // 自动切到下一条
    expect(String(stored.result ?? '')).toBe('成功');
    expect(attempts).toMatch(/da stripe/u);          // §8：支付说明一律写「da stripe」
    expect(String(stored.payoutDate ?? '')).not.toBe('');
    expect(String(read('PaymentRequest', asked.id).status ?? '')).toBe('已支付');
    expect(() => domainRepository.create('Payment', { request: asked.id, payer: who.id, dealer: host.id, amount: 640, paidOn: today }, admin))
      .toThrow(/已经支付|不可撤销|不可重复/u);
  });

  it('全部来源失败 → 标记未付并留下可重试的痕迹', () => {
    const host = dealer('B'); const who = payer(host, 'B'); const asked = request(host, who, 'PR-T002');
    domainRepository.create('PaymentSource', { label: 'Visa •••• 9', payer: who.id, kind: 'Stripe 银行卡', priority: 1, active: true, simulateFailure: true, addedOn: '2026-02-01' }, admin);
    domainRepository.create('PaymentSource', { label: 'Apple Pay', payer: who.id, kind: 'Apple Pay', priority: 2, active: true, simulateFailure: true, addedOn: '2026-02-02' }, admin);
    const paid = domainRepository.create('Payment', { request: asked.id, payer: who.id, dealer: host.id, amount: 640, paidOn: today }, admin);
    expect(String(read('Payment', paid.id).result ?? '')).toBe('失败');
    expect(String(read('PaymentRequest', asked.id).status ?? '')).toMatch(/未付/u);
  });

  it('关闭账户：延迟 1 个月算出生效日，两步走到已关闭；多通道通知各自留档', () => {
    const host = dealer('C'); const who = payer(host, 'C');
    const asking = domainRepository.update('Payer', who.id, { closeMode: '延迟 1 个月' }, who.version, admin);
    const closing = domainRepository.transition('Payer', who.id, '关闭申请中', asking.version, admin);
    expect(String(closing.status ?? '')).toBe('关闭申请中');
    expect(String(read('Payer', who.id).closeOn ?? '')).not.toBe('');
    const closed = domainRepository.transition('Payer', who.id, '已关闭', closing.version, admin);
    expect(String(closed.status ?? '')).toBe('已关闭');
    for (const channel of ['邮件', '短信', 'WhatsApp', '推送', 'App 内通知']) {
      const log = domainRepository.create('NotificationLog', { title: `账户关闭通知 · ${channel}`, dealer: host.id, payer: who.id,
        channel, body: `付款人 ${String(who.displayName ?? '')} 已关闭账户；已支付款项不可撤销。`, sentAt: new Date().toISOString(), delivery: '已发送' }, admin);
      expect(String(read('NotificationLog', log.id).channel ?? '')).toBe(channel);
    }
    const channels = new Set(rows('NotificationLog').map(row => String(row.channel ?? '')));
    expect(channels.size).toBeGreaterThanOrEqual(5);
  });
});
