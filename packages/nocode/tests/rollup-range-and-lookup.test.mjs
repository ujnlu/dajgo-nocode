import assert from 'node:assert/strict';
import test from 'node:test';
import { sharedFile } from './paths.mjs';

// 两件事，同一个 join。
//
// 1) `where` 只有等值与排除，没有范围 —— 「只算金额大于 X 的」「只算这几个状态的」表达不了。
// 2) 只有入向聚合（子→父），没有出向单值查找（本行→目标）：本行有个引用指向汇率表/单价表，
//    要把那一行的某列取过来参与本行计算。formula 只读 `record[name]` 同行自己的列。
const { rollupsOf, rollupValuesFor, lookupsOf, lookupValuesFor } = await import(
  await sharedFile('ProviderAdapters/local-sqlite/server/manus-domain/rollup-fields.ts'));

const SUM = { entity: 'ClaimLine', via: 'claim', aggregate: 'sum', field: 'amount' };
const PARENTS = [{ id: 'p-1', claimNo: 'BX-0001' }];
const sumOf = (where, rows) =>
  rollupValuesFor({ ...SUM, ...(where ? { where } : {}) }, PARENTS, 'claimNo', rows).get('p-1');

// ——— 1) 数值范围 ———————————————————————————————————————————————

test('where 支持数值下界：只有达到门槛的子行算数', () => {
  const rows = [
    { claim: 'p-1', amount: 100 }, { claim: 'p-1', amount: 1000 }, { claim: 'p-1', amount: 5000 },
  ];
  assert.equal(sumOf({ field: 'amount', gte: 1000 }, rows), 6000);
  assert.equal(sumOf({ field: 'amount', gt: 1000 }, rows), 5000);
});

test('where 支持数值上界', () => {
  const rows = [
    { claim: 'p-1', amount: 100 }, { claim: 'p-1', amount: 1000 }, { claim: 'p-1', amount: 5000 },
  ];
  assert.equal(sumOf({ field: 'amount', lte: 1000 }, rows), 1100);
  assert.equal(sumOf({ field: 'amount', lt: 1000 }, rows), 100);
});

test('上下界可以同时写，闭区间', () => {
  const rows = [50, 100, 500, 1000, 5000].map(amount => ({ claim: 'p-1', amount }));
  assert.equal(sumOf({ field: 'amount', gte: 100, lte: 1000 }, rows), 1600);
});

// 范围判据用的数字表示必须和求和那一侧同一个 —— 否则 '1,234.50' 进得了 sum、进不了 where。
test('范围判据认同一种数字表示，千分位与空白不改变结果', () => {
  const rows = [{ claim: 'p-1', amount: '1,234.50' }, { claim: 'p-1', amount: ' 17.25 ' }];
  assert.equal(sumOf({ field: 'amount', gte: 1000 }, rows), 1234.5);
  assert.equal(sumOf({ field: 'amount', lt: 1000 }, rows), 17.25);
});

// 一个读不出数的格子不可能「大于 1000」，也不可能「小于 1000」—— 它没有位置。
test('非数字的格子在任何数值范围里都不算数', () => {
  const rows = ['', null, undefined, 'not-money', {}, true].map(amount => ({ claim: 'p-1', amount }));
  assert.equal(sumOf({ field: 'amount', gte: 0 }, rows), 0);
  assert.equal(sumOf({ field: 'amount', lte: 1e9 }, rows), 0);
});

test('范围可以落在另一列上，不必是被求和的那一列', () => {
  const rows = [
    { claim: 'p-1', amount: 100, qty: 1 }, { claim: 'p-1', amount: 200, qty: 9 },
  ];
  assert.equal(sumOf({ field: 'qty', gte: 5 }, rows), 200);
});

// 过滤在计数之前，和 equals/notIn 同一条：「有多少笔大额销售」和「有多少笔销售」是两个数。
test('count 也跟着范围变小', () => {
  const rows = [100, 1000, 5000].map(amount => ({ claim: 'p-1', amount }));
  const spec = { entity: 'ClaimLine', via: 'claim', aggregate: 'count', where: { field: 'amount', gte: 1000 } };
  assert.equal(rollupValuesFor(spec, PARENTS, 'claimNo', rows).get('p-1'), 2);
});

// ——— 1b) 枚举范围 ———————————————————————————————————————————————

test('where 支持枚举集合 in：算这几个状态里的', () => {
  const rows = [
    { claim: 'p-1', amount: 100, status: '已确认' },
    { claim: 'p-1', amount: 200, status: '草稿' },
    { claim: 'p-1', amount: 400, status: '已收款' },
  ];
  assert.equal(sumOf({ field: 'status', in: ['已确认', '已收款'] }, rows), 500);
});

test('空的 in 是一句读不懂的声明，当作没写', () => {
  const rows = [{ claim: 'p-1', amount: 100, status: '草稿' }];
  assert.equal(sumOf({ field: 'status', in: [] }, rows), 100);
});

// ——— 1c) 读不懂当作没写 ———————————————————————————————————————————

test('读不懂的范围声明当作没写，而不是过滤掉一切', () => {
  const rows = [{ claim: 'p-1', amount: 100 }, { claim: 'p-1', amount: 900 }];
  for (const where of [
    { field: 'amount', gte: 'a lot' }, { field: 'amount', gte: null },
    { field: 'amount', lte: {} }, { field: 'amount', gt: NaN },
    { field: 'amount', in: 'not-a-list' }, { field: 'amount' },
  ]) {
    assert.equal(sumOf(where, rows), 1000, JSON.stringify(where));
  }
});

test('rollupsOf 带上范围键，读不懂的那些不带', () => {
  const [ok] = rollupsOf({ fields: [
    { name: 'big', rollup: { ...SUM, where: { field: 'amount', gte: 1000, lt: 5000 } } },
  ] });
  assert.deepEqual(ok.spec.where, { field: 'amount', gte: 1000, lt: 5000 });
  const [dropped] = rollupsOf({ fields: [
    { name: 'x', rollup: { ...SUM, where: { field: 'amount', gte: 'huge' } } },
  ] });
  assert.equal(dropped.spec.where, undefined);
});

// 日期范围要一个「现在」，而「现在」正由另一条 lane 统一。这里不自己定义第二个。
test('日期范围没有被偷偷实现成第二个「现在」', () => {
  const rows = [{ claim: 'p-1', amount: 100, day: '2020-01-01' }];
  // `thisMonth` / `withinDays` 这类记号读不懂，于是当作没写 —— 不是静默算成 0。
  assert.equal(sumOf({ field: 'day', thisMonth: true }, rows), 100);
  assert.equal(sumOf({ field: 'day', withinDays: 30 }, rows), 100);
});

// ——— 2) 出向单值查找 ————————————————————————————————————————————

const RATE = { name: 'rate', spec: { entity: 'Currency', via: 'currency', field: 'rate' } };

test('lookupsOf 只收读得懂的声明，缺一个键就忽略', () => {
  const found = lookupsOf({ fields: [
    { name: 'rate', lookupField: RATE.spec },
    { name: 'noEntity', lookupField: { via: 'currency', field: 'rate' } },
    { name: 'noVia', lookupField: { entity: 'Currency', field: 'rate' } },
    { name: 'noField', lookupField: { entity: 'Currency', via: 'currency' } },
    { name: 'plain' },
  ] });
  assert.deepEqual(found.map(item => item.name), ['rate']);
});

// 出向：本行 `record[via]` 指向目标行。方向和 rollup 相反，而两种关系写法要认同一套。
test('沿出向引用把目标行的一列取过来，id 与身份串两种写法都认', () => {
  const rows = [
    { id: 'r-1', currency: 'c-usd' }, { id: 'r-2', currency: 'USD' }, { id: 'r-3', currency: 'c-eur' },
  ];
  const targets = [{ id: 'c-usd', code: 'USD', rate: 7.1 }, { id: 'c-eur', code: 'EUR', rate: 7.8 }];
  const values = lookupValuesFor(RATE.spec, rows, 'code', targets);
  assert.equal(values.get('r-1'), 7.1);
  assert.equal(values.get('r-2'), 7.1);
  assert.equal(values.get('r-3'), 7.8);
});

test('取来的值不限于数字 —— 单价表里的名称、汇率表里的币种都取得过来', () => {
  const values = lookupValuesFor(
    { entity: 'Currency', via: 'currency', field: 'code' },
    [{ id: 'r-1', currency: 'c-usd' }], 'code', [{ id: 'c-usd', code: 'USD', rate: 7.1 }]);
  assert.equal(values.get('r-1'), 'USD');
});

test('引用为空、指向不存在的行、目标没有那一列 —— 都是没有值，不是 0', () => {
  const targets = [{ id: 'c-usd', code: 'USD', rate: 7.1 }];
  const of = row => lookupValuesFor(RATE.spec, [row], 'code', targets).get('r');
  assert.equal(of({ id: 'r' }), null);
  assert.equal(of({ id: 'r', currency: '' }), null);
  assert.equal(of({ id: 'r', currency: 'c-gone' }), null);
  assert.equal(of({ id: 'r', currency: 'c-usd' }), 7.1);
  assert.equal(
    lookupValuesFor({ ...RATE.spec, field: 'missing' }, [{ id: 'r', currency: 'c-usd' }], 'code', targets).get('r'),
    null);
});

// 50 行不能变成 50 次查找：目标表被索引一次，之后每一行是一次 Map 命中。
test('一趟建索引，对目标表的遍历次数不随行数增长', () => {
  const spy = () => {
    let reads = 0;
    const targets = Array.from({ length: 20 }, (_, index) => ({ id: `c-${index}`, code: `C${index}`, rate: index }));
    const counted = targets.map(target => new Proxy(target, {
      get(object, key) { if (key === 'id' || key === 'code') reads += 1; return object[key]; },
    }));
    return { counted, reads: () => reads };
  };
  const rowsOf = count =>
    Array.from({ length: count }, (_, index) => ({ id: `r-${index}`, currency: `c-${index % 20}` }));
  const few = spy();
  assert.equal(lookupValuesFor(RATE.spec, rowsOf(2), 'code', few.counted).get('r-1'), 1);
  const many = spy();
  assert.equal(lookupValuesFor(RATE.spec, rowsOf(50), 'code', many.counted).get('r-33'), 13);
  // 索引阶段的读取次数只由目标表决定：2 行和 50 行完全一样。每行一次查找做不到这个。
  assert.equal(many.reads(), few.reads());
});

// 出向查找和入向聚合共用同一套关系解析 —— 不是第二份遍历。
test('查找到的值能当作 formula 的操作数参与本行计算', async () => {
  const { formulaValuesFor } = await import(
    await sharedFile('ProviderAdapters/local-sqlite/server/manus-domain/formula-fields.ts'));
  const row = { id: 'r-1', currency: 'c-usd', amount: 100 };
  const values = lookupValuesFor(RATE.spec, [row], 'code', [{ id: 'c-usd', code: 'USD', rate: 7.1 }]);
  const merged = { ...row, rate: values.get('r-1') };
  assert.equal(
    formulaValuesFor([{ name: 'local', formula: 'amount * rate' }], merged).local, 710);
});

// ——— 回归守门：现有三类行为字节不变 ——————————————————————————————

test('回归守门：无 where / equals / notIn 三类行为不变', () => {
  const rows = [
    { claim: 'p-1', amount: 100, status: '已确认' },
    { claim: 'p-1', amount: 200, status: '已取消' },
    { claim: 'p-1', amount: 400, status: '草稿' },
  ];
  assert.equal(sumOf(undefined, rows), 700);
  assert.equal(sumOf({ field: 'status', equals: '已确认' }, rows), 100);
  assert.equal(sumOf({ field: 'status', notIn: ['已取消'] }, rows), 500);
  assert.equal(sumOf({ field: 'status', notIn: ['已取消', '草稿'] }, rows), 100);
  // equals 仍然是严格相等，不被范围逻辑改写成数值比较
  assert.equal(sumOf({ field: 'amount', equals: 100 }, rows), 100);
  assert.equal(sumOf({ field: 'amount', equals: '100' }, rows), 0);
});

test('回归守门：equals 与范围同时写时，两条都要成立', () => {
  const rows = [
    { claim: 'p-1', amount: 100, status: '已确认' },
    { claim: 'p-1', amount: 900, status: '已确认' },
    { claim: 'p-1', amount: 900, status: '草稿' },
  ];
  assert.equal(sumOf({ field: 'status', equals: '已确认' }, rows), 1000);
});
