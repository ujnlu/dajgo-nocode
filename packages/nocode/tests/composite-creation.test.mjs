// 黄金流程要求「父 + 必需子行」时,创建表面得能一次把它们录进去 —— D8.2 = 0.5。
//
// 评审要开三次表单才能建出一笔完整销售:先建 Sale、再建 SaleItem、再建 Payment。三个串行
// 弹窗,而且中间那两步只能从父记录的详情页进(`related-records.tsx` 的「新增 · 明细」按
// **这条宿主行**的授权画,那个宿主行得先存在)。
//
// 判据不是另造的,它是 `record-invariants.ts` 的 `childRequirementsOf` 逐条复刻:
// 「无过滤的 sum/count rollup + 这个实体有生命周期」。那一族已经用同一条判据在**运行时**
// 拦住了没有子行的父记录(`emptyRollupProblem` 在离开初态那一次推进上拦),于是同一条判据
// 在**创建表面**上问的是同一件事的另一半:被拦住的那笔记录,读者有没有一个地方能一次把它
// 建完整。两头共用一条判据,不会各说各话。
import assert from 'node:assert/strict';
import test from 'node:test';
import { compositeCreationProblems, childRollupRequirements } from '../scripts/composite-creation.mjs';

// 一笔销售:合计是 SaleItem 的无过滤 sum,自己有生命周期。
const SALE = {
  name: 'Sale',
  fields: [
    { name: 'code', type: 'text' },
    { name: 'total', type: 'number', rollup: { entity: 'SaleItem', via: 'sale', aggregate: 'sum', field: 'amount' } },
    { name: 'status', type: 'status', options: [{ value: 'draft' }, { value: 'delivered' }], transitions: [{ from: 'draft', to: 'delivered' }] },
  ],
};
const SALE_ITEM = { name: 'SaleItem', fields: [{ name: 'sale', type: 'relation', target: 'Sale', required: true }, { name: 'amount', type: 'number' }] };
const app = extra => ({ entities: [SALE, SALE_ITEM], views: [], ...extra });

test('判据与 childRequirementsOf 一致:无过滤 sum rollup + 生命周期 = 一条必需子行集合', () => {
  const found = childRollupRequirements(app());
  assert.equal(found.length, 1);
  assert.deepEqual(
    { parent: found[0].parent, child: found[0].child, rollup: found[0].rollup },
    { parent: 'Sale', child: 'SaleItem', rollup: 'total' });
});

test('没有生命周期就不算 —— 没有「离开初态那一次推进」可拦,也就没有非得一次建完的理由', () => {
  const noLifecycle = { ...SALE, fields: SALE.fields.filter(field => field.name !== 'status') };
  assert.deepEqual(childRollupRequirements({ entities: [noLifecycle, SALE_ITEM] }), []);
});

test('带 where 的条件聚合不算 —— 它的 0 有第二种读法', () => {
  const conditional = {
    ...SALE,
    fields: SALE.fields.map(field => (field.name === 'total'
      ? { ...field, rollup: { ...field.rollup, where: { field: 'void', value: false } } }
      : field)),
  };
  assert.deepEqual(childRollupRequirements({ entities: [conditional, SALE_ITEM] }), []);
});

test('average / min / max 不算 —— 它们的空集是 null,不是 0', () => {
  for (const aggregate of ['average', 'min', 'max']) {
    const other = {
      ...SALE,
      fields: SALE.fields.map(field => (field.name === 'total' ? { ...field, rollup: { ...field.rollup, aggregate } } : field)),
    };
    assert.deepEqual(childRollupRequirements({ entities: [other, SALE_ITEM] }), [], aggregate);
  }
});

test('显式开关关得掉 —— 整个实体和单独一列', () => {
  assert.deepEqual(childRollupRequirements({ entities: [{ ...SALE, requireChildren: false }, SALE_ITEM] }), []);
  assert.deepEqual(childRollupRequirements({ entities: [{ ...SALE, requireChildren: { total: false } }, SALE_ITEM] }), []);
});

// ---------------------------------------------------------------------------------------

const listView = extra => ({ id: 'sales', type: 'EntityList', entities: ['Sale'], columns: ['code', 'total'], actions: ['create', 'update'], ...extra });

test('父记录的创建表面录不进必需子行时报出来', () => {
  const problems = compositeCreationProblems(app({ views: [listView()] }));
  assert.equal(problems.length, 1);
  assert.equal(problems[0].view, 'sales');
  assert.equal(problems[0].parent, 'Sale');
  assert.equal(problems[0].child, 'SaleItem');
  // 报的是一道题,而这道题得说清「运行时那一头会拦」——否则读者不知道这为什么是缺陷。
  assert.match(problems[0].detail, /SaleItem/u);
});

test('声明了内联子行的创建表面不报 —— 声明得对的样子长这样', () => {
  for (const key of ['childForms', 'inlineChildren', 'createWith']) {
    const problems = compositeCreationProblems(app({ views: [listView({ [key]: [{ entity: 'SaleItem', via: 'sale' }] })] }));
    assert.deepEqual(problems, [], key);
  }
});

test('内联声明得指向那个子实体 —— 挂着另一个实体的内联块不算答案', () => {
  const problems = compositeCreationProblems(app({
    entities: [SALE, SALE_ITEM, { name: 'Note', fields: [{ name: 'sale', type: 'relation', target: 'Sale' }] }],
    views: [listView({ childForms: [{ entity: 'Note', via: 'sale' }] })],
  }));
  assert.equal(problems.length, 1, '内联块装的是 Note,而被要求的子行集合是 SaleItem');
});

test('没有创建表面就不报 —— 建不了的记录不存在「建得完整不完整」这个问题', () => {
  assert.deepEqual(
    compositeCreationProblems(app({ views: [listView({ actions: ['update'] })] })),
    [], '这一页只读不建');
  assert.deepEqual(compositeCreationProblems(app({ views: [] })), [], '整个产品没有它的页面');
});

// 标定时才发现的那一半:一张 `EntityForm` 不声明 actions,它的**种类**就是「这是一张录入
// 表单」。只认 `actions` 的话,72 份载荷 942 个视图里有 23 个上的这道门整体静默失效 ——
// 实测 `frappe-light-c-only-02-budget-r29` 的 `PlannedBill` 有一条必需子行集合、有一张
// `bill-form`,而判据一个字都没说。
test('EntityForm 不声明 actions 也是创建表面 —— 它的种类就是那句声明', () => {
  const problems = compositeCreationProblems(app({
    views: [{ id: 'sale-form', type: 'EntityForm', entities: ['Sale'] }],
  }));
  assert.equal(problems.length, 1);
  assert.equal(problems[0].view, 'sale-form');
});

test('明确说了自己只有别的动作时不猜它还能建', () => {
  assert.deepEqual(
    compositeCreationProblems(app({ views: [{ id: 'sale-form', type: 'EntityForm', entities: ['Sale'], actions: ['update'] }] })),
    [], 'actions 写了而里面没有 create,那是作者说过的话');
});

test('EntityList 不声明 actions 时不算创建表面 —— 一张表格没说过自己能建', () => {
  assert.deepEqual(
    compositeCreationProblems(app({ views: [{ id: 'sales', type: 'EntityList', entities: ['Sale'], columns: ['code'] }] })),
    []);
});

test('同一个父实体有两条必需子行集合时,两条各自报 —— 少一条就少一次录入', () => {
  const withPayment = {
    ...SALE,
    fields: [
      ...SALE.fields,
      { name: 'paid', type: 'number', rollup: { entity: 'Payment', via: 'sale', aggregate: 'sum', field: 'amount' } },
    ],
  };
  const problems = compositeCreationProblems({
    entities: [withPayment, SALE_ITEM, { name: 'Payment', fields: [{ name: 'sale', type: 'relation', target: 'Sale', required: true }, { name: 'amount', type: 'number' }] }],
    views: [listView()],
  });
  assert.deepEqual(problems.map(problem => problem.child).sort(), ['Payment', 'SaleItem']);
});

test('两条里补了一条也还报剩下那一条 —— 部分答案不是答案', () => {
  const withPayment = {
    ...SALE,
    fields: [...SALE.fields, { name: 'paid', type: 'number', rollup: { entity: 'Payment', via: 'sale', aggregate: 'sum', field: 'amount' } }],
  };
  const problems = compositeCreationProblems({
    entities: [withPayment, SALE_ITEM, { name: 'Payment', fields: [{ name: 'sale', type: 'relation', target: 'Sale', required: true }, { name: 'amount', type: 'number' }] }],
    views: [listView({ childForms: [{ entity: 'SaleItem', via: 'sale' }] })],
  });
  assert.deepEqual(problems.map(problem => problem.child), ['Payment']);
});

test('子实体不在这份契约里时不报 —— 比不出来一律放行', () => {
  assert.deepEqual(
    compositeCreationProblems({ entities: [SALE], views: [listView()] }),
    [], 'rollup 指着一个不存在的实体,那是另一条门的事');
});
