// 会计规则的验收测试：批准即入账（增量累加）、借贷不平衡拒绝批准、审批仅通知审批人渠道。
// 每条用例在 SAVEPOINT 里跑，不留痕迹。
import { afterEach, beforeEach, describe, expect, it } from 'vitest';
import { domainRepository } from './repository';
import { domainDatabase } from './database';

const accountant = { id: 'acct-probe', role: 'accountant' };
const approver = { id: 'apv-probe', role: 'approver' };
const num = (value: unknown): number => Number(value) || 0;
let counter = 0;
const suffix = () => '-T' + Date.now().toString(36) + (counter++).toString(36);
// 测试库是空的（vitest 用自己的数据目录），科目由用例自己建，不依赖演示数据。
const accountByName = (name: string) => domainRepository.create('Account', {
  code: String(1000 + (counter++)), name: name + suffix(), type: name.includes('收入') ? '收入' : '资产', debit: 0, credit: 0,
}, accountant);
const outboxCount = () => (domainDatabase.prepare('SELECT COUNT(*) AS n FROM manus_outbox').get() as { n: number }).n;
const newEntry = (description: string) => domainRepository.create('JournalEntry', {
  number: 'JE' + suffix(), date: '2026-09-06', description, approvalStatus: 'Draft',
}, accountant);
const addLine = (entry: string, account: string, debit: number, credit: number) => domainRepository.create('JournalLine', {
  summary: `${debit ? '借' : '贷'} ${account}` + suffix(), entry, account, debit, credit,
}, accountant);

describe('会计规则：审批入账与试算平衡', () => {
  beforeEach(() => { domainDatabase.exec('SAVEPOINT acct_probe'); });
  afterEach(() => { domainDatabase.exec('ROLLBACK TO SAVEPOINT acct_probe'); domainDatabase.exec('RELEASE SAVEPOINT acct_probe'); });

  it('批准一张借贷平衡的凭证：分录行按科目累加进借方/贷方累计，余额按 credit − debit 分列且不出现负数（增量累加，不重算历史）', () => {
    const cash = accountByName('库存现金');
    const revenue = accountByName('主营业务收入');
    const before = { cashDebit: num(cash.debit), revenueCredit: num(revenue.credit), cashCredit: num(cash.credit) };
    const entry = newEntry('测试：现金销售');
    addLine(entry.id, cash.id, 300, 0);
    addLine(entry.id, revenue.id, 0, 300);
    const submitted = domainRepository.transition('JournalEntry', entry.id, 'Submitted', entry.version, accountant);
    const approved = domainRepository.transition('JournalEntry', entry.id, 'Approved', submitted.version, approver);
    expect(approved.approvalStatus).toBe('Approved');
    const cashAfter = domainRepository.get('Account', cash.id, accountant);
    const revenueAfter = domainRepository.get('Account', revenue.id, accountant);
    expect(num(cashAfter.debit)).toBe(before.cashDebit + 300);
    expect(num(cashAfter.credit)).toBe(before.cashCredit);
    expect(num(revenueAfter.credit)).toBe(before.revenueCredit + 300);
    for (const account of [cashAfter, revenueAfter]) {
      const balance = num(account.credit) - num(account.debit);
      expect(num(account.creditBalance)).toBe(balance > 0 ? balance : 0);
      expect(num(account.debitBalance)).toBe(balance < 0 ? -balance : 0);
      expect(num(account.debitBalance)).toBeGreaterThanOrEqual(0);
      expect(num(account.creditBalance)).toBeGreaterThanOrEqual(0);
    }
    // 第二张凭证再批准一次：在上一次的结果上继续累加，而不是重新计算全部历史。
    const second = newEntry('测试：再收现金');
    addLine(second.id, cash.id, 50, 0);
    addLine(second.id, revenue.id, 0, 50);
    const submitted2 = domainRepository.transition('JournalEntry', second.id, 'Submitted', second.version, accountant);
    domainRepository.transition('JournalEntry', second.id, 'Approved', submitted2.version, approver);
    expect(num(domainRepository.get('Account', cash.id, accountant).debit)).toBe(before.cashDebit + 350);
  });

  it('借贷不平衡（或没有分录行）的凭证不能批准：服务端 400 拒绝，状态不动，科目累计不变', () => {
    const cash = accountByName('库存现金');
    const before = num(cash.debit);
    const unbalanced = newEntry('测试：只有借方');
    addLine(unbalanced.id, cash.id, 500, 0);
    const submitted = domainRepository.transition('JournalEntry', unbalanced.id, 'Submitted', unbalanced.version, accountant);
    expect(() => domainRepository.transition('JournalEntry', unbalanced.id, 'Approved', submitted.version, approver))
      .toThrowError(expect.objectContaining({ code: 'BAD_REQUEST' }));
    expect(domainRepository.get('JournalEntry', unbalanced.id, accountant).approvalStatus).toBe('Submitted');
    expect(num(domainRepository.get('Account', cash.id, accountant).debit)).toBe(before);
    const empty = newEntry('测试：没有分录行');
    const submittedEmpty = domainRepository.transition('JournalEntry', empty.id, 'Submitted', empty.version, accountant);
    expect(() => domainRepository.transition('JournalEntry', empty.id, 'Approved', submittedEmpty.version, approver)).toThrow();
  });

  it('只有审批人能批准：会计自己按「批准」被服务端拒绝', () => {
    const cash = accountByName('库存现金');
    const revenue = accountByName('主营业务收入');
    const entry = newEntry('测试：会计自批');
    addLine(entry.id, cash.id, 10, 0);
    addLine(entry.id, revenue.id, 0, 10);
    const submitted = domainRepository.transition('JournalEntry', entry.id, 'Submitted', entry.version, accountant);
    expect(() => domainRepository.transition('JournalEntry', entry.id, 'Approved', submitted.version, accountant)).toThrow();
    expect(domainRepository.get('JournalEntry', entry.id, accountant).approvalStatus).toBe('Submitted');
  });

  it('提交审批只向审批人渠道发一条通知：发件箱恰好多一条、指向 inbox 集成，创建者一条也没有', () => {
    const before = outboxCount();
    const entry = newEntry('测试：通知审批人');
    domainRepository.transition('JournalEntry', entry.id, 'Submitted', entry.version, accountant);
    expect(outboxCount()).toBe(before + 1);
    const row = domainDatabase.prepare('SELECT * FROM manus_outbox ORDER BY rowid DESC LIMIT 1').get() as Record<string, unknown>;
    const channel = String(row.integration ?? row.integration_id ?? row.channel ?? '');
    expect(channel).toBe('inbox');
    const text = JSON.stringify(row);
    expect(text).toContain(String(entry.number));
    expect(text).not.toContain(accountant.id + '"');
  });
});
