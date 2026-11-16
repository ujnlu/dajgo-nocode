// `reconcileFixtureRelations` 的两个洞,一个是判据缺席,另一个是判据越权。
//
// 第一半 —— 单 relation 实体的判据真空。
//
//   `fixture-relation-coherence.mjs:22` 在 `relations.length < 2 && rules.length === 0` 时
//   直接 `continue`。理由曾经是「只有一条关系,没有第二条可以和它对齐」—— 但一条关系照样
//   可以指错:它可以指向一条**根本不存在于种子里**的目标记录。那种情况以前既不被修正、
//   也不被报告,整个实体从这个函数眼里消失。一条只有 `customer` 一个关系列的 `Sale`,
//   种子里写 `customer: '不存在的名字'`,过去连一句 `unresolved` 都没有。
//
// 第二半 —— relink 覆盖作者手写值,这一条比真空严重一档。
//
//   实测记在 internal-admin 的 T10:`relinked:124`,而其中作者手工配对**写对的** 8 条
//   被打乱成 5/8 不一致。作者显式写定的配对是一句陈述,不是一个待优化的初值:
//   `Refund.order = 'O1'` 说的是「这笔退款针对 O1 这一单」。求解器为了让别的列凑齐一个
//   「协调」的组合,会把它换成 `O2` —— 于是作者写对了也会被改错,而且改动无声。
//
//   正确的顺序是:作者写定且**在种子里指得到**的配对是约束,不是变量。求解器只在剩下的
//   自由列上搜;凑不齐就报 `unresolved`,而不是回头去改作者写定的那一条。
//
// 守门(反向):作者没写配对时 relink 仍然要工作 —— 否则这条修法就是把整个函数关掉。
import assert from 'node:assert/strict';
import test from 'node:test';
import { reconcileFixtureRelations } from '../scripts/fixture-relation-coherence.mjs';

const field = (name, relationEntity) => ({ name, relationEntity });
const entry = (entity, records) => ({ entity, identityField: 'name', records });

// ── 第二半:作者写定的配对必须被尊重 ──────────────────────────────────────────
//
// `Refund` 三个关系列。作者把 8 条退款逐条配好:每条的 order / payment 都落在同一个
// account 上,所以整份种子本来就是协调的。求解器不该动其中任何一个字节。
function coherentRefunds() {
  const accounts = ['A', 'B', 'C', 'D'];
  const orders = accounts.flatMap(a => [{ name: `O${a}1`, account: a }, { name: `O${a}2`, account: a }]);
  const payments = accounts.flatMap(a => [{ name: `P${a}1`, account: a }, { name: `P${a}2`, account: a }]);
  // 作者手工配对写对的 8 条:每条都挑了同一 account 下的第二个 order 与第一个 payment。
  const refunds = accounts.flatMap(a => [
    { name: `R${a}x`, account: a, order: `O${a}2`, payment: `P${a}1` },
    { name: `R${a}y`, account: a, order: `O${a}1`, payment: `P${a}2` },
  ]);
  return [
    entry('Account', accounts.map(name => ({ name }))),
    entry('Order', orders),
    entry('Payment', payments),
    entry('Refund', refunds),
  ];
}

const REFUND_FIELDS = new Map([
  ['Account', []],
  ['Order', [field('account', 'Account')]],
  ['Payment', [field('account', 'Account')]],
  ['Refund', [field('account', 'Account'), field('order', 'Order'), field('payment', 'Payment')]],
]);

test('作者手工配对写对的 8 条不被打乱', () => {
  const entries = coherentRefunds();
  const before = structuredClone(entries);
  const result = reconcileFixtureRelations(entries, REFUND_FIELDS);
  assert.deepEqual(result, { changed: 0, unresolved: [] }, '一份本来就协调的种子不该被改一个字节');
  assert.deepEqual(entries, before);
});

test('作者写定的配对是约束而不是变量:凑不齐就报,不许回头改它', () => {
  // 作者写死 `order: 'OA2'`（account A）与 `payment: 'PB1'`（account B）—— 两者不可能
  // 落在同一个 account 上。求解器过去会把 `order` 换成 `OB…` 让 account 对齐;
  // 那是把作者的陈述当成初值。现在它必须原样保留并报告。
  const entries = coherentRefunds();
  const impossible = { name: 'Rbad', account: 'A', order: 'OA2', payment: 'PB1' };
  entries.at(-1).records.push(impossible);
  const before = structuredClone(impossible);

  const result = reconcileFixtureRelations(entries, REFUND_FIELDS);
  assert.deepEqual(
    entries.at(-1).records.at(-1),
    before,
    '作者显式写定且在种子里指得到的配对,一个字都不许被换掉',
  );
  assert.equal(result.unresolved.length, 1, '凑不齐要说出来');
  assert.match(result.unresolved[0], /Refund:Rbad/u);
});

test('作者没写配对时 relink 仍然工作 —— U8 的反向守门', () => {
  const entries = coherentRefunds();
  // 三个关系列全空:没有任何作者陈述,求解器有完全的自由,应该配出一组协调组合。
  entries.at(-1).records.push({ name: 'Rblank' });
  const result = reconcileFixtureRelations(entries, REFUND_FIELDS);
  const filled = entries.at(-1).records.at(-1);
  assert.ok(filled.account && filled.order && filled.payment, '三列都要被填上');
  const order = entries[1].records.find(row => row.name === filled.order);
  const payment = entries[2].records.find(row => row.name === filled.payment);
  assert.equal(filled.account, order.account, '填出来的组合仍然是协调的');
  assert.equal(filled.account, payment.account);
  assert.ok(result.changed >= 3);
  assert.deepEqual(result.unresolved, []);

  // 半空也算没写:作者只写了 account,剩下两列由求解器补。
  const half = coherentRefunds();
  half.at(-1).records.push({ name: 'Rhalf', account: 'C' });
  reconcileFixtureRelations(half, REFUND_FIELDS);
  const partial = half.at(-1).records.at(-1);
  assert.equal(partial.account, 'C', '作者写定的那一列原样保留');
  assert.equal(half[1].records.find(row => row.name === partial.order).account, 'C');
  assert.equal(half[2].records.find(row => row.name === partial.payment).account, 'C');
});

test('指向种子里不存在的目标不算作者陈述 —— 那是一个打错的名字', () => {
  const entries = coherentRefunds();
  // `OZ9` 不在 Order 池里。这不是「作者写定的配对」,是一个指不到的名字,
  // 求解器应该把它换成一条真实存在的记录。
  entries.at(-1).records.push({ name: 'Rtypo', account: 'B', order: 'OZ9', payment: 'PB2' });
  const result = reconcileFixtureRelations(entries, REFUND_FIELDS);
  const fixed = entries.at(-1).records.at(-1);
  assert.notEqual(fixed.order, 'OZ9', '指不到的名字要被换成种子里真实存在的记录');
  assert.equal(entries[1].records.find(row => row.name === fixed.order).account, 'B');
  assert.equal(fixed.account, 'B', '作者写定且指得到的两列原样保留');
  assert.equal(fixed.payment, 'PB2');
  assert.deepEqual(result.unresolved, []);
});

// ── 第一半:单 relation 实体不再是判据真空 ──────────────────────────────────
const SINGLE = new Map([
  ['Customer', []],
  ['Sale', [field('customer', 'Customer')]],
]);

test('单 relation 实体也被检查:指不到的目标被换成真实记录', () => {
  const entries = [
    entry('Customer', [{ name: '林美玲' }, { name: '陳志明' }]),
    entry('Sale', [
      { name: 'S1', customer: '林美玲' },
      { name: 'S2', customer: '不存在的名字' },
    ]),
  ];
  const result = reconcileFixtureRelations(entries, SINGLE);
  assert.equal(entries[1].records[0].customer, '林美玲', '作者写对的那一条原样保留');
  assert.ok(
    ['林美玲', '陳志明'].includes(entries[1].records[1].customer),
    '指不到的那一条被换成种子里真实存在的客户,而不是被无声放过',
  );
  assert.equal(result.changed, 1);
  assert.deepEqual(result.unresolved, []);
});

test('单 relation 实体的目标池为空时报告,而不是伪造一条目标', () => {
  const entries = [
    entry('Customer', []),
    entry('Sale', [{ name: 'S1', customer: '林美玲' }]),
  ];
  const before = structuredClone(entries);
  const result = reconcileFixtureRelations(entries, SINGLE);
  assert.deepEqual(entries, before, '不许凭空造一条客户');
  assert.equal(result.unresolved.length, 1);
  assert.match(result.unresolved[0], /Sale:S1/u);
});
