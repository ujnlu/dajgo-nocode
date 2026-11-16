// 一张单不能不带条目就往前走。
//
// 「一笔 ₺140,000 的待处理销售,不带任何销售条目和付款就保存下来了」—— 一份土耳其经销商销售
// 交付的 blocker,复现是 `New Sale → 填单号和金额 → 直接保存 → 读回 Beklemede`。金额写在单头,
// 而这笔钱由哪些条目组成、收没收到,库里一条都没有。
//
// 这个文件钉三件事,少一件这条规则就没有用:缺了要拦、齐了要放、**作废那条路永远通**。
import test from 'node:test';
import assert from 'node:assert/strict';

const M = '../packages/shared/ProviderAdapters/local-sqlite/server/manus-domain/required-children.ts';

const label = name => name;
const rows = table => entity => table[entity] ?? [];

test('声明读得懂就带上，读不懂当作没写', async () => {
  const { requirementsOf } = await import(M);
  assert.deepEqual(requirementsOf({ name: 'Sale', requiresChildren: [{ entity: 'SaleItem', via: 'sale' }] }),
    [{ entity: 'SaleItem', via: 'sale', min: 1 }]);
  // 一个被误读成 0 的下限等于没有下限,所以读不懂的 `min` 回落到 1 而不是 0。
  assert.deepEqual(requirementsOf({ name: 'Sale', requiresChildren: [{ entity: 'X', via: 'y', min: 'lots' }] }),
    [{ entity: 'X', via: 'y', min: 1 }]);
  assert.deepEqual(requirementsOf({ name: 'Sale' }), []);
  assert.deepEqual(requirementsOf({ name: 'Sale', requiresChildren: [{ entity: 'X' }] }), [], 'via 缺了就不是一条声明');
});

test('缺子记录时说出缺多少，而不是只说「不行」', async () => {
  const { missingChildren, requirementsOf } = await import(M);
  const sale = { id: 'sale-1', code: 'SAL-EVAL-001' };
  const need = requirementsOf({ name: 'Sale', requiresChildren: [
    { entity: 'SaleItem', via: 'sale' }, { entity: 'Payment', via: 'sale' },
  ] });
  const problems = missingChildren(sale, 'code', need, rows({}), label);
  assert.deepEqual(problems, ['SaleItem: 0/1', 'Payment: 0/1'],
    '拦住之后还要说清还差什么 —— 「不行」是一条读不懂的错误');
});

test('两种父记录引用都认：表单存行 id，播种存标识串', async () => {
  const { missingChildren, requirementsOf } = await import(M);
  const need = requirementsOf({ name: 'Sale', requiresChildren: [{ entity: 'SaleItem', via: 'sale' }] });
  const sale = { id: 'sale-1', code: 'SAL-EVAL-001' };
  // 只认一种,就会在另一种历史上把一张齐的单拦下来。
  assert.deepEqual(missingChildren(sale, 'code', need, rows({ SaleItem: [{ sale: 'sale-1' }] }), label), []);
  assert.deepEqual(missingChildren(sale, 'code', need, rows({ SaleItem: [{ sale: 'SAL-EVAL-001' }] }), label), []);
});

test('min 大于 1 时按条数算', async () => {
  const { missingChildren, requirementsOf } = await import(M);
  const need = requirementsOf({ name: 'Sale', requiresChildren: [{ entity: 'SaleItem', via: 'sale', min: 2 }] });
  const sale = { id: 's', code: 's' };
  assert.deepEqual(missingChildren(sale, 'code', need, rows({ SaleItem: [{ sale: 's' }] }), label), ['SaleItem: 1/2']);
  assert.deepEqual(missingChildren(sale, 'code', need, rows({ SaleItem: [{ sale: 's' }, { sale: 's' }] }), label), []);
});

test('作废那条路永远通 —— 否则这道校验是一个没有出口的房间', async () => {
  const { requirementApplies } = await import(M);
  const { closedStatesOf } = await import(
    '../packages/shared/ProviderAdapters/local-sqlite/server/manus-domain/closed-record.ts');
  const machine = {
    field: 'status',
    states: ['草稿', '已提交', '已取消'],
    transitions: [
      { from: ['草稿'], to: '已提交' },
      { from: ['草稿', '已提交'], to: '已取消', terminalType: 'terminated' },
      { from: ['已提交'], to: '草稿' },
    ],
  };
  // 「已取消」没有出边 —— 一张填错了的空草稿必须始终能作废。
  const closed = closedStatesOf(machine);
  assert.equal(requirementApplies(closed, '已取消'), false);
  // 往前推进要查。
  assert.equal(requirementApplies(closed, '已提交'), true);
  // 关闭态由 `closed-record.ts` 算,这里只读它 —— 「往前」和「收摊」不会各说各话。
  assert.deepEqual([...closed], ['已取消']);
});

test('契约编译带得过去 —— 声明了却到不了服务端的规则比没有更坏', async () => {
  const { compileDomainPlan } = await import('../packages/shared/scripts/domain-plan.mjs');
  const plan = compileDomainPlan({
    app: {
      name: 'probe',
      entities: [
        { name: 'Sale', label: '销售', primaryField: 'code',
          requiresChildren: [{ entity: 'SaleItem', via: 'sale' }],
          fields: [{ name: 'code', label: '单号', type: 'text' }] },
        { name: 'SaleItem', label: '销售条目', primaryField: 'code',
          fields: [{ name: 'code', label: '条目', type: 'text' },
            { name: 'sale', label: '销售', type: 'relation', relationEntity: 'Sale' }] },
      ],
      roles: { defaultRole: 'admin', roles: { admin: { access: '*' } } },
      views: [{ id: 'sales', type: 'EntityList', title: '销售', entity: 'Sale' }],
    },
  });
  const sale = plan.entities.find(entity => entity.name === 'Sale');
  assert.deepEqual(sale.requiresChildren, [{ entity: 'SaleItem', via: 'sale' }]);
  const item = plan.entities.find(entity => entity.name === 'SaleItem');
  assert.equal(item.requiresChildren, undefined, '没声明的实体不该多出一个空数组');
});
