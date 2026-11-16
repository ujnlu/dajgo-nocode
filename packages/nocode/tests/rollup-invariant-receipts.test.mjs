// 一条带 `where` 的 `rollup` 是可以只读证伪的，而在这之前 `invariant` 一族只读 `rules[]`，
// 于是用契约自己的键实现了「批准后累加到科目表」的产品照旧被判「没有可执行的不变式」。
//
// 反验的落点在最后两条：一个把合计写死、或回读旧数字的产品必须一张回执都拿不到，否则这支
// 探针只是把 disqualified 换成了假绿。
import test from 'node:test';
import assert from 'node:assert/strict';
import { rollupCounted, rollupReceipts, invariantProved } from '../scripts/lib/receipt-prober.mjs';

const rollup = { entity: 'JournalLine', via: 'account', field: 'amount', aggregate: 'sum',
  where: { field: 'posting', equals: 'posted' } };
const parents = [{ id: 'acc-1', code: 'ACC-0001', credit: 300 }];
const children = [
  { id: 'l1', account: 'acc-1', amount: 100, posting: 'posted' },
  { id: 'l2', account: 'acc-1', amount: 200, posting: 'posted' },
  { id: 'l3', account: 'acc-1', amount: 999, posting: 'unposted' },
];

test('where 过滤的合计对得上，且被排除的那些确实没算进去', () => {
  const observed = rollupReceipts({ rollup, column: 'credit', parents, children, primaryField: 'code' });
  assert.deepEqual(observed.receipts.sort(), ['counterexample-refused', 'success-persisted']);
  assert.equal(invariantProved(observed.receipts), true);
});

test('关系那一头认 primaryField，不只认 id', () => {
  const byName = children.map(row => ({ ...row, account: 'ACC-0001' }));
  const observed = rollupReceipts({ rollup, column: 'credit', parents, children: byName, primaryField: 'code' });
  assert.equal(invariantProved(observed.receipts), true);
});

test('没有被排除的子行时只拿到 success-persisted —— invariant 照旧不成立', () => {
  const only = children.filter(row => row.posting === 'posted');
  const observed = rollupReceipts({ rollup, column: 'credit', parents, children: only, primaryField: 'code' });
  assert.deepEqual(observed.receipts, ['success-persisted']);
  assert.equal(invariantProved(observed.receipts), false);
});

test('合计写死的产品一张回执都拿不到，并且不一致被报出来', () => {
  const wrong = [{ id: 'acc-1', code: 'ACC-0001', credit: 0 }];
  const observed = rollupReceipts({ rollup, column: 'credit', parents: wrong, children, primaryField: 'code' });
  assert.deepEqual(observed.receipts, []);
  assert.equal(observed.mismatches.length, 1);
  assert.match(observed.why, /对不上/u);
});

test('把被排除的那一行也算了进去的产品，同样拿不到回执', () => {
  const all = [{ id: 'acc-1', code: 'ACC-0001', credit: 1299 }];
  const observed = rollupReceipts({ rollup, column: 'credit', parents: all, children, primaryField: 'code' });
  assert.deepEqual(observed.receipts, []);
});

test('合计为零证明不了在算 —— 0 === 0 是恒真的观察', () => {
  const empty = [{ id: 'acc-9', code: 'ACC-0009', credit: 0 }];
  const none = [{ id: 'l9', account: 'acc-9', amount: 5, posting: 'unposted' }];
  const observed = rollupReceipts({ rollup, column: 'credit', parents: empty, children: none, primaryField: 'code' });
  assert.deepEqual(observed.receipts, []);
});

test('sum 之外的聚合不走这条路', () => {
  const counting = { ...rollup, aggregate: 'count' };
  assert.deepEqual(rollupReceipts({ rollup: counting, column: 'credit', parents, children }).receipts, []);
});

test('rollupCounted 与产物里的 counted 同一套判据', () => {
  assert.equal(rollupCounted(undefined, { posting: 'x' }), true);
  assert.equal(rollupCounted({ field: 'posting', notIn: ['void'] }, { posting: 'void' }), false);
  assert.equal(rollupCounted({ field: 'amount', gte: 1000 }, { amount: '1,200' }), true);
  assert.equal(rollupCounted({ field: 'amount', gte: 1000 }, { amount: '—' }), false);
  assert.equal(rollupCounted({ field: 'posting', in: ['posted'] }, { posting: 'draft' }), false);
});
