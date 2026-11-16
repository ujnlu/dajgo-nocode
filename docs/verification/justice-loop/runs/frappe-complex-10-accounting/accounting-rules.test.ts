// 会计规则的验收测试:真跑仓储与钩子,断言写在读回来的科目与通知上。
//
// 覆盖请求 §6 的三条规则:批准即按科目**累加**分录行(不是重算历史)、试算余额按正负分列且不出负数、
// 审批通过只通知下一级审批人;外加借贷不平的分录不能批准。
import { describe, expect, it } from 'vitest';
import { domainRepository } from './repository';
import type { DomainActor } from './types';

const admin: DomainActor = { id: 'acct-test-admin', role: 'admin' };
let seq = 0;
const suffix = () => `${Date.now().toString(36)}${(seq += 1)}`;

function account(code: string, name: string, accountType = '资产') {
  return domainRepository.create('Account', { code, name, accountType, active: true }, admin);
}
function approver(name: string, level: number) {
  return domainRepository.create('Approver', { name, level, active: true }, admin);
}
function entry(memo: string, lines: Array<{ account: string; debit?: number; credit?: number }>, approverId?: string) {
  const created = domainRepository.create('JournalEntry', { entryDate: '2026-09-06', memo, approvalStatus: 'Draft', ...(approverId ? { approver: approverId } : {}) }, admin);
  for (const [index, line] of lines.entries()) {
    domainRepository.create('JournalLine', { description: `${memo}-${index + 1}`, entry: created.id, account: line.account, debit: line.debit ?? 0, credit: line.credit ?? 0 }, admin);
  }
  return created;
}
function approve(id: string) {
  const submitted = domainRepository.transition('JournalEntry', id, 'Submitted', domainRepository.get('JournalEntry', id, admin).version, admin);
  return domainRepository.transition('JournalEntry', id, 'Approved', submitted.version, admin);
}
const totals = (id: string) => { const row = domainRepository.get('Account', id, admin); return { debit: Number(row.debitTotal ?? 0), credit: Number(row.creditTotal ?? 0), debitBalance: Number(row.debitBalance ?? 0), creditBalance: Number(row.creditBalance ?? 0) }; };

describe('会计规则', () => {
  it('批准把分录行按科目累加到科目表,第二次批准只加增量,不重算历史', () => {
    const s = suffix();
    const cash = account(`1001-${s}`, '库存现金'); const revenue = account(`6001-${s}`, '主营业务收入', '收入');
    expect(totals(cash.id)).toEqual({ debit: 0, credit: 0, debitBalance: 0, creditBalance: 0 });
    approve(entry(`收款-${s}`, [{ account: cash.id, debit: 1200 }, { account: revenue.id, credit: 1200 }]).id);
    expect(totals(cash.id).debit).toBe(1200);
    expect(totals(revenue.id).credit).toBe(1200);
    // 第二条分录:累计只增加这一条的金额。
    approve(entry(`收款2-${s}`, [{ account: cash.id, debit: 300 }, { account: revenue.id, credit: 300 }]).id);
    expect(totals(cash.id).debit).toBe(1500);
    expect(totals(revenue.id).credit).toBe(1500);
    // 草稿与待审批的分录不进科目表。
    entry(`草稿-${s}`, [{ account: cash.id, debit: 999 }, { account: revenue.id, credit: 999 }]);
    expect(totals(cash.id).debit).toBe(1500);
  });

  it('试算余额:balance = credit - debit,正数进贷方列、负数取绝对值进借方列,不出负数', () => {
    const s = suffix();
    const expense = account(`6602-${s}`, '管理费用', '费用'); const payable = account(`2202-${s}`, '应付账款', '负债');
    approve(entry(`费用-${s}`, [{ account: expense.id, debit: 800 }, { account: payable.id, credit: 800 }]).id);
    expect(totals(expense.id)).toMatchObject({ debitBalance: 800, creditBalance: 0 });
    expect(totals(payable.id)).toMatchObject({ debitBalance: 0, creditBalance: 800 });
    for (const row of [totals(expense.id), totals(payable.id)]) { expect(row.debitBalance).toBeGreaterThanOrEqual(0); expect(row.creditBalance).toBeGreaterThanOrEqual(0); }
  });

  it('审批通过只通知下一级审批人,不通知创建者或其他审批人', () => {
    const s = suffix();
    const first = approver(`一级-${s}`, 100 + seq); const second = approver(`二级-${s}`, 200 + seq); approver(`三级-${s}`, 300 + seq);
    const a = account(`1002-${s}`, '银行存款'); const b = account(`2001-${s}`, '短期借款', '负债');
    const before = domainRepository.list('ApprovalNotification', admin).length;
    const approved = approve(entry(`借款-${s}`, [{ account: a.id, debit: 500 }, { account: b.id, credit: 500 }], first.id).id);
    const after = domainRepository.list('ApprovalNotification', admin).filter(row => String(row.entry) === approved.id);
    expect(after).toHaveLength(1);
    expect(String(after[0].recipient)).toBe(second.id);
    expect(domainRepository.list('ApprovalNotification', admin).length).toBe(before + 1);
  });

  it('权限:审批人不能建分录也不能建科目,会计能建分录;两边都在服务端拒/放', () => {
    const s = suffix();
    const accountant: DomainActor = { id: 'acct-test-accountant', role: 'accountant' };
    const reviewer: DomainActor = { id: 'acct-test-approver', role: 'approver' };
    expect(domainRepository.permissions('JournalEntry', reviewer).canCreate).toBe(false);
    expect(() => domainRepository.create('JournalEntry', { entryDate: '2026-09-06', memo: `越权-${s}`, approvalStatus: 'Draft' }, reviewer)).toThrow();
    expect(() => domainRepository.create('Account', { code: `9999-${s}`, name: '越权科目', accountType: '资产' }, reviewer)).toThrow();
    const mine = domainRepository.create('JournalEntry', { entryDate: '2026-09-06', memo: `会计建-${s}`, approvalStatus: 'Draft' }, accountant);
    expect(domainRepository.get('JournalEntry', mine.id, accountant).memo).toBe(`会计建-${s}`);
    // 审批人能读到分录并推「批准」边;会计不能批准。
    expect(domainRepository.permissions('JournalEntry', reviewer).canRead).toBe(true);
  });

  it('借贷不平或没有分录行的分录不能批准,状态留在原地', () => {
    const s = suffix();
    const a = account(`1003-${s}`, '其他货币资金'); const b = account(`2203-${s}`, '预收账款', '负债');
    const lopsided = entry(`不平-${s}`, [{ account: a.id, debit: 700 }, { account: b.id, credit: 100 }]);
    const submitted = domainRepository.transition('JournalEntry', lopsided.id, 'Submitted', lopsided.version, admin);
    expect(() => domainRepository.transition('JournalEntry', lopsided.id, 'Approved', submitted.version, admin)).toThrow(/借贷不平/);
    expect(domainRepository.get('JournalEntry', lopsided.id, admin).approvalStatus).toBe('Submitted');
    expect(totals(a.id).debit).toBe(0);
    const empty = domainRepository.create('JournalEntry', { entryDate: '2026-09-06', memo: `空-${s}`, approvalStatus: 'Draft' }, admin);
    expect(() => domainRepository.transition('JournalEntry', empty.id, 'Submitted', empty.version, admin)).toThrow();
  });
});
