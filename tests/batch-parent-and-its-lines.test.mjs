// 一张单加它的 N 条明细，一次提交。
//
// 两份交付的核心写入死在这里，判词分别是：
//  - `defect.checkout.partial-composite-result` —— 父落了库，后面的明细被拒，屏幕上是一句
//    红字而库里是一张没有明细的单。作者写的是 `for (const line of lines) create(...)`，
//    一个循环不是一个事务。
//  - 另一份销售系统「三商品表单已形成，但提交被核心写入问题阻断」。它一个人连带 D1 八条、
//    D4、D6、D8 一起判了 0，D0 本身还是一个乘在总分上的 blocker 档位。
//
// `writeBatch` 从一开始就是**一个事务**，缺的只是一句话：第 1 条写入怎么指向第 0 条刚建出来
// 的那一行。明细行的 `sale` 列要一个 id，而那个 id 在客户端发出请求时还不存在。于是作者只剩
// 「循环 create」和「把关系列留空」两条路 —— 上面两份就是这两条路各自的样子。
//
// 现在批次里的写入可以拿 `$new.<序号>` 当**整个**值。这一族测试钉住它、以及它四条「宁可拒，
// 不要写一个看起来像数据的东西」的边界。

import test from 'node:test';
import assert from 'node:assert/strict';
import { register } from 'node:module';

process.env.VITEST = '1';
register('../packages/forge/tests/adapter-resolver.mjs', import.meta.url);
const base = '../packages/shared/ProviderAdapters/local-sqlite/server/manus-domain/';
const { domainPlan: plan } = await import(`${base}plan.ts`);
const text = (name, extra = {}) => ({ name, sourceType: 'text', logicalType: 'string', nullable: true, ...extra });
const number = name => ({ name, sourceType: 'number', logicalType: 'number', nullable: true });

plan.entities = [
  { name: 'Sale', primaryField: 'reference', fields: [text('reference'), text('customer'), text('note')] },
  {
    name: 'SaleItem',
    primaryField: 'product',
    fields: [
      text('product'),
      number('quantity'),
      // 必填。判词里那两份的明细行都是必填关系 —— 留空整批被拒，正是「提交进不去」的样子。
      { name: 'sale', sourceType: 'relation', logicalType: 'string', nullable: false, relation: { entity: 'Sale' } },
    ],
  },
];
plan.policies = [{ kind: 'role', id: 'admin', definition: { access: '*' } }];
plan.stateMachines = [];
plan.actions = [];
plan.workflows = [];

const { domainRepository: repo } = await import(`${base}repository.ts`);
const { domainDatabase: db } = await import(`${base}database.ts`);
const admin = { id: 'batch-admin', role: 'admin' };
test.after(() => db.close());

const itemsOf = saleId => repo.list('SaleItem', admin).filter(row => row.sale === saleId);

test('一张单加三条明细，一次提交，三条都挂在这张单上', () => {
  const written = repo.writeBatch([
    { entity: 'Sale', data: { reference: 'S-1', customer: '张三' } },
    { entity: 'SaleItem', data: { product: 'iQ500', quantity: 1, sale: '$new.0' } },
    { entity: 'SaleItem', data: { product: 'BTA_310', quantity: 2, sale: '$new.0' } },
    { entity: 'SaleItem', data: { product: 'KM-7', quantity: 3, sale: '$new.0' } },
  ], admin);
  const sale = written[0];
  assert.ok(sale.id, '父行要有 id');
  assert.equal(itemsOf(sale.id).length, 3);
  // 回读的是明细自己那一行，不是批次的回执 —— 「保存成功」和「库里真的挂上了」是两件事。
  for (const row of written.slice(1)) assert.equal(row.sale, sale.id);
});

test('后面一条被拒，整张单一起退回去 —— 不留半张', () => {
  const before = repo.list('Sale', admin).length;
  assert.throws(() => repo.writeBatch([
    { entity: 'Sale', data: { reference: 'S-2', customer: '李四' } },
    { entity: 'SaleItem', data: { product: '好的', quantity: 1, sale: '$new.0' } },
    // 必填的关系列留空：这一条必被拒。
    { entity: 'SaleItem', data: { product: '坏的', quantity: 1 } },
  ], admin));
  assert.equal(repo.list('Sale', admin).length, before,
    '父行留在了库里 —— 这正是 partial-composite-result 那句判词');
  assert.equal(repo.list('SaleItem', admin).filter(row => row.product === '好的').length, 0);
});

test('往前指和自指一律拒，不是悄悄填一个空串', () => {
  // 一个顺序执行的批次里，「第 3 条产生的 id」在第 1 条那一刻没有答案。给它空串就是把
  // 「无解」写成「没填」，而必填检查会把那句错误报在关系列上，读的人去查表结构。
  assert.throws(() => repo.writeBatch([
    { entity: 'SaleItem', data: { product: 'x', sale: '$new.1' } },
    { entity: 'Sale', data: { reference: 'S-3' } },
  ], admin), /a batch runs in order/u);
  assert.throws(() => repo.writeBatch([
    { entity: 'Sale', data: { reference: 'S-4' } },
    { entity: 'SaleItem', data: { product: 'x', sale: '$new.1' } },
  ], admin), /cannot reference 1/u);
});

test('越界和写歪的序号一律拒', () => {
  // 原样写进关系列得到的是一条指向不存在记录的引用：列表照样画得出来，只是那一格永远解析
  // 不出名字 —— 一个看起来完全像数据的坏值。宁可当场 400。
  assert.throws(() => repo.writeBatch([
    { entity: 'Sale', data: { reference: 'S-5' } },
    { entity: 'SaleItem', data: { product: 'x', sale: '$new.9' } },
  ], admin), /cannot reference 9/u);
  assert.throws(() => repo.writeBatch([
    { entity: 'Sale', data: { reference: 'S-6' } },
    { entity: 'SaleItem', data: { product: 'x', sale: '$new.abc' } },
  ], admin), /must read \$new\.<index>/u);
});

test('只认整个值相等 —— 备注里那句话不是引用', () => {
  const written = repo.writeBatch([
    // 一条真实的备注可以含着这几个字。子串替换会把它改成一个 uuid，而那看起来完全像是
    // 操作员自己打的 —— 没有任何人会去怀疑一行自己写下的备注。
    { entity: 'Sale', data: { reference: 'S-7', note: '差价 $new.0 元，见附件' } },
    { entity: 'SaleItem', data: { product: 'y', sale: '$new.0' } },
  ], admin);
  assert.equal(written[0].note, '差价 $new.0 元，见附件');
  assert.equal(written[1].sale, written[0].id);
});

test('update 也进这张表 —— 建父、挂子、回头更新父，三步走一个事务', () => {
  const written = repo.writeBatch([
    { entity: 'Sale', data: { reference: 'S-8', customer: '王五' } },
  ], admin);
  const sale = written[0];
  const second = repo.writeBatch([
    { entity: 'Sale', id: sale.id, expectedVersion: sale.version, data: { customer: '王五（改）' } },
    { entity: 'SaleItem', data: { product: 'z', quantity: 1, sale: '$new.0' } },
  ], admin);
  assert.equal(second[0].customer, '王五（改）');
  assert.equal(second[1].sale, sale.id, 'update 那一行的 id 也该指得到');
});

test('每一条写入还是走 create/update 本人 —— 权限一条都没绕过去', () => {
  plan.policies = [
    { kind: 'role', id: 'admin', definition: { access: '*' } },
    { kind: 'role', id: 'clerk', definition: { entities: { Sale: { read: true } } } },
  ];
  assert.throws(() => repo.writeBatch([
    { entity: 'Sale', data: { reference: 'S-9' } },
    { entity: 'SaleItem', data: { product: 'w', sale: '$new.0' } },
  ], { id: 'clerk-1', role: 'clerk' }));
  assert.equal(repo.list('Sale', admin).filter(row => row.reference === 'S-9').length, 0);
  plan.policies = [{ kind: 'role', id: 'admin', definition: { access: '*' } }];
});
