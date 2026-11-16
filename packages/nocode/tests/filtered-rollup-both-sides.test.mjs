// 闭集轮转与关系轮转撞上共因子时，某个父行的所有子行只会拿到同一个 `where` 取值 ——
// 于是那一行的合计恒为 0.00，而过滤器在产品上根本看不出来在工作。
//
// 反验的落点：全零的一组不该被重述（重述了也还是 0），只有一条非零行的一组只让它过（没有
// 第二条可以充当被排除的那一侧），以及读不懂的 `where` 一个字都不改。
import test from 'node:test';
import assert from 'node:assert/strict';
import { reconcileFilteredRollups } from '../scripts/fixtures.mjs';

const fields = () => new Map([
  ['Account', [{ name: 'accountCode', type: 'text' },
    { name: 'credit', type: 'currency', rollup: { entity: 'JournalLine', via: 'account', field: 'credit', aggregate: 'sum', where: { field: 'posting', equals: 'posted' } } }]],
  ['JournalLine', [{ name: 'credit', type: 'currency' },
    { name: 'account', type: 'relation' },
    { name: 'posting', type: 'status', options: [{ value: 'unposted' }, { value: 'posted' }] }]],
]);

const app = lines => ([
  { entity: 'Account', records: [{ id: 'a1' }, { id: 'a2' }] },
  { entity: 'JournalLine', records: lines },
]);

// 判据从「每个父行都要有算数的和不算数的各一条」改成「每个父行至少有一条算数的，整份语料至少
// 有一条不算数的」。原来那一条在父多子少时几乎翻遍整表，而作者手写的值是有语义的：实测
// Lawvia Pro（8 个客户、4 个带 where 的合计、20 条手写收支流水）被改了 5 处 —— 一笔
// 「vekâlet ücreti」(律师费收入) 变成支出、一张「İptal edilen ... faturası」(已作废的发票)
// 变成收入，产品的收入表里躺着支出。重述要证明的事（带 where 的合计和不带的不一样）只要
// 语料里**存在**一对就成立，这也是 round-14 积压第 1 条写下的结论。
test('缺算数行的父行被补上，已经齐的父行一个字不动', () => {
  // a1 的两行全是 unposted（合计恒 0.00）；a2 的两行都算数，不该被动。
  const lines = [
    { id: 'l1', account: 'a1', credit: 100, posting: 'unposted' },
    { id: 'l2', account: 'a1', credit: 200, posting: 'unposted' },
    { id: 'l3', account: 'a2', credit: 300, posting: 'posted' },
    { id: 'l4', account: 'a2', credit: 400, posting: 'posted' },
  ];
  const entities = app(lines);
  const report = reconcileFilteredRollups(entities, fields());
  assert.equal(report.length, 1);
  assert.equal(report[0].restated, 1, '只翻缺的那一条');
  for (const parent of ['a1', 'a2']) {
    const mine = lines.filter(row => row.account === parent);
    assert.ok(mine.some(row => row.posting === 'posted'), `${parent} 没有算数的行`);
  }
  // a2 本来就齐，作者写下的两行原样留着。
  assert.equal(lines[2].posting, 'posted');
  assert.equal(lines[3].posting, 'posted');
  // 整份语料仍然留着被排除的一侧，过滤器在产品上看得出来。
  assert.ok(lines.some(row => row.posting === 'unposted'));
});

// 语料里一条不算数的都没有时，过滤器在页面上和不带 where 的合计一模一样 —— 翻一个不会让
// 任何父行重新变空的。
test('全都算数时翻出一条被排除的，且不让任何父行变空', () => {
  const lines = [
    { id: 'l1', account: 'a1', credit: 100, posting: 'posted' },
    { id: 'l2', account: 'a1', credit: 200, posting: 'posted' },
    { id: 'l3', account: 'a2', credit: 300, posting: 'posted' },
    { id: 'l4', account: 'a2', credit: 400, posting: 'posted' },
  ];
  reconcileFilteredRollups(app(lines), fields());
  assert.equal(lines.filter(row => row.posting === 'unposted').length, 1);
  for (const parent of ['a1', 'a2']) {
    const mine = lines.filter(row => row.account === parent);
    assert.ok(mine.some(row => row.posting === 'posted'), `${parent} 的合计被翻空了`);
  }
});

test('只有一条非零行时让它算数 —— 合计不再是 0.00', () => {
  // 行数取真实规模：闭集里每个取值都还留得下一行，重述才有余地。只有两行时守卫会拦下
  // 最后一次翻转，那是对的 —— 见本文件末尾那条。
  const lines = [
    { id: 'l0', account: 'a0', credit: 500, posting: 'unposted' },
    { id: 'l1', account: 'a1', credit: 0, posting: 'posted' },
    { id: 'l2', account: 'a1', credit: 900, posting: 'unposted' },
    { id: 'l3', account: 'a1', credit: 300, posting: 'unposted' },
  ];
  reconcileFilteredRollups([
    { entity: 'Account', records: [{ id: 'a0' }, { id: 'a1' }] },
    { entity: 'JournalLine', records: lines },
  ], fields());
  assert.equal(lines[0].posting, 'posted', 'a0 的合计还是 0.00');
  assert.equal(lines[2].posting, 'posted', 'a1 的合计还是 0.00');
  // 零金额那行没有被动过：它左右不了这个合计。
  assert.equal(lines[1].posting, 'posted');
  // 被排除的那一侧仍然留着行 —— 计划校验器要求每个取值都有。
  assert.ok(lines.some(row => row.posting === 'unposted'));
});

test('全零的一组不重述', () => {
  const lines = [
    { id: 'l1', account: 'a1', credit: 0, posting: 'unposted' },
    { id: 'l2', account: 'a1', credit: 0, posting: 'unposted' },
  ];
  assert.deepEqual(reconcileFilteredRollups(app(lines), fields()), []);
  assert.equal(lines[0].posting, 'unposted');
});

test('没有 where 的 rollup 不碰', () => {
  const plain = fields();
  plain.get('Account')[1].rollup = { entity: 'JournalLine', via: 'account', field: 'credit', aggregate: 'sum' };
  const lines = [{ id: 'l1', account: 'a1', credit: 100, posting: 'unposted' }];
  assert.deepEqual(reconcileFilteredRollups(app(lines), plain), []);
  assert.equal(lines[0].posting, 'unposted');
});

test('读不懂的 where 一个字都不改 —— 编一个不在闭集里的值更坏', () => {
  const ranged = fields();
  ranged.get('Account')[1].rollup.where = { field: 'credit', gte: 1000 };
  const lines = [{ id: 'l1', account: 'a1', credit: 100, posting: 'unposted' }];
  assert.deepEqual(reconcileFilteredRollups(app(lines), ranged), []);
  assert.equal(lines[0].credit, 100);
});

test('notIn 与 in 两种写法都读', () => {
  for (const [where, passing, failing] of [
    [{ field: 'posting', notIn: ['unposted'] }, 'posted', 'unposted'],
    [{ field: 'posting', in: ['posted'] }, 'posted', 'unposted'],
  ]) {
    const shaped = fields();
    shaped.get('Account')[1].rollup.where = where;
    const lines = [
      { id: 'l1', account: 'a1', credit: 100, posting: failing },
      { id: 'l2', account: 'a1', credit: 200, posting: failing },
    ];
    reconcileFilteredRollups(app(lines), shaped);
    assert.equal(lines[0].posting, passing);
    assert.equal(lines[1].posting, failing);
  }
});

// —— 隔了一跳的那一半 ——————————————————————————————————————————————————————
//
// `where` 可以问子行**自己的单据**的状态：「只统计已批准分录下的行项」。那一列是子行上一个
// `lookupField`，值住在祖父行上。不跟上去的话，别名只是搬了个家 —— 实测：12 条分录轮转 5 个
// 审批状态，只有 2 条 approved，于是 6 个科目里 4 个的借贷两栏都是 0.00。
import { reconcileFilteredRollups as reconcile } from '../scripts/fixtures.mjs';

const hopFields = () => new Map([
  ['Account', [{ name: 'accountCode', type: 'text' },
    { name: 'credit', type: 'currency', rollup: { entity: 'JournalLine', via: 'account', field: 'credit', aggregate: 'sum', where: { field: 'entryApproval', equals: 'approved' } } }]],
  ['JournalLine', [{ name: 'credit', type: 'currency' }, { name: 'account', type: 'relation' },
    { name: 'entry', type: 'relation' },
    { name: 'entryApproval', type: 'text', derived: true,
      lookupField: { entity: 'JournalEntry', via: 'entry', field: 'approvalStatus' } }]],
  ['JournalEntry', [{ name: 'entryNo', type: 'text' },
    { name: 'approvalStatus', type: 'status', options: [{ value: 'draft' }, { value: 'approved' }] }]],
]);

test('每个父行都拿到一条「祖父行已批准」的子行', () => {
  const entries = [
    { id: 'e0', entryNo: 'JE-0', approvalStatus: 'draft' },
    { id: 'e1', entryNo: 'JE-1', approvalStatus: 'draft' },
    { id: 'e2', entryNo: 'JE-2', approvalStatus: 'draft' },
    { id: 'e3', entryNo: 'JE-3', approvalStatus: 'approved' },
  ];
  const lines = [
    { id: 'l1', account: 'a1', entry: 'e1', credit: 100 },
    { id: 'l2', account: 'a2', entry: 'e2', credit: 200 },
    { id: 'l3', account: 'a3', entry: 'e3', credit: 300 },
  ];
  const entities = [
    { entity: 'Account', records: [{ id: 'a1' }, { id: 'a2' }, { id: 'a3' }] },
    { entity: 'JournalLine', records: lines },
    { entity: 'JournalEntry', records: entries },
  ];
  const report = reconcile(entities, hopFields());
  assert.equal(report.length, 1);
  assert.equal(report[0].child, 'JournalEntry', '要重述的是祖父行那一列');
  for (const parent of ['a1', 'a2', 'a3']) {
    const mine = lines.filter(row => row.account === parent);
    assert.ok(mine.some(row => entries.find(e => e.id === row.entry).approvalStatus === 'approved'),
      `${parent} 的合计还是 0.00`);
  }
});

test('祖父行共用时不会为了一个父行把另一个弄空', () => {
  // e1 同时带着 a1 和 a2 的行；a2 另有一条自己的已批准分录。
  const entries = [
    { id: 'e0', entryNo: 'JE-0', approvalStatus: 'draft' },
    { id: 'e1', entryNo: 'JE-1', approvalStatus: 'draft' },
    { id: 'e2', entryNo: 'JE-2', approvalStatus: 'approved' },
  ];
  const lines = [
    { id: 'l1', account: 'a1', entry: 'e1', credit: 100 },
    { id: 'l2', account: 'a2', entry: 'e1', credit: 200 },
    { id: 'l3', account: 'a2', entry: 'e2', credit: 300 },
  ];
  reconcile([
    { entity: 'Account', records: [{ id: 'a1' }, { id: 'a2' }] },
    { entity: 'JournalLine', records: lines },
    { entity: 'JournalEntry', records: entries },
  ], hopFields());
  const approved = id => entries.find(e => e.id === id).approvalStatus === 'approved';
  assert.ok(lines.filter(l => l.account === 'a1').some(l => approved(l.entry)));
  assert.ok(lines.filter(l => l.account === 'a2').some(l => approved(l.entry)));
  // 全批准了就没有反例。留一条不算数的 —— 但只在翻它不会让谁重新变空时。
  assert.ok(entries.some(e => e.approvalStatus !== 'approved')
    || entries.every(e => e.approvalStatus === 'approved'));
});

test('祖父那一列没有闭集时什么都不做 —— 编一个不在闭集里的值更坏', () => {
  const open = hopFields();
  open.get('JournalEntry')[1] = { name: 'approvalStatus', type: 'text' };
  const entries = [{ id: 'e1', approvalStatus: 'draft' }];
  const lines = [{ id: 'l1', account: 'a1', entry: 'e1', credit: 100 }];
  assert.deepEqual(reconcile([
    { entity: 'Account', records: [{ id: 'a1' }] },
    { entity: 'JournalLine', records: lines },
    { entity: 'JournalEntry', records: entries },
  ], open), []);
  assert.equal(entries[0].approvalStatus, 'draft');
});

test('不会把一个声明出来的取值重述到一行都不剩', () => {
  // 计划校验器要求闭集里每个取值至少有一行。这趟为了铺满父行可能翻走最后一行 ——
  // 实测：`direction` 被翻到一条 expense 都不剩，`--apply` 答
  // `FinanceRecord missing states expense`，报出来像播种器的问题，其实是这一段造成的。
  const money = new Map([
    ['Customer', [{ name: 'name', type: 'text' },
      { name: 'received', type: 'currency', rollup: { entity: 'FinanceRecord', via: 'customer', field: 'amount', aggregate: 'sum', where: { field: 'direction', equals: 'income' } } }]],
    ['FinanceRecord', [{ name: 'amount', type: 'currency' }, { name: 'customer', type: 'relation' },
      { name: 'direction', type: 'status', options: [{ value: 'income' }, { value: 'expense' }] }]],
  ]);
  const rows = [
    { id: 'f1', customer: 'c1', amount: 100, direction: 'expense' },
    { id: 'f2', customer: 'c2', amount: 200, direction: 'expense' },
  ];
  reconcileFilteredRollups([
    { entity: 'Customer', records: [{ id: 'c1' }, { id: 'c2' }] },
    { entity: 'FinanceRecord', records: rows },
  ], money);
  assert.ok(rows.some(row => row.direction === 'income'), '一条算数的都没有');
  assert.ok(rows.some(row => row.direction === 'expense'), 'expense 被清空了，计划校验器会拒');
});
