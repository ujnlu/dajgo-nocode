// 判据要读渲染器**实际做了什么**，不是读一个作者写不出来的声明。
//
// 三条同形的假阴，每一条都会把一条已经兑现的需求推进 needs-ai，再由 `judge --business`
// 判成 disqualified（它只要 needsAi>0 就是 blocker）：
//
//  1. `viewFilterFields` 只认声明的 `filterFields` / `filters`。而 `filterFields`
//     **根本不在 derive 的 payload 契约里** —— `nocode payload derive` 的 views 形状是
//     `{id,type,title,entity,route,routeParam,columns,actions,stateField,colorField,
//     schedule,query,metrics}`。任何 derive 出来的产品 + 任何提到筛选/搜索的需求
//     = 永久 needs-ai，作者没有任何写法能满足它。
//     渲染器那一侧是无条件的：`entity-list-view.tsx` 里 `const searchable = true`，
//     `const searchFields = lookup?.fields ?? columnFields.map(f => f.name)`。
//
//  2. `viewProjectsField` 只认声明的投影数组。而单记录面不声明就是**全画**：
//     `entity-detail-view.tsx` 的原话是「what this View declares it shows, or the whole
//     record when it declares nothing」，表单那一侧 `formFieldsFor` 返回全部可填字段。
//
//  3. 字段短语切分不认 `或`，且把「产品详细信息」削成半截词「产品详细」。
//
// 实测（产品管理系统，声明列 stockCode/name/purchasePrice/saleStatus 等）：列表搜索框输入
// `XLRP` 命中 1 条、`产品3` 1 条、`2830` 1 条、`在售` 1 条、`ZZZNOPE` 0 条并出空态 ——
// 四个列都真的在过滤。同一个 app 上 needs-ai 从 8 降到 1，剩下那条（`条形码` 对不上
// 「库存代码」）是真的语义问题，该走 AI。
import assert from 'node:assert/strict';
import test from 'node:test';
import { buildSemanticProofLedger } from '../scripts/lib/semantic-proof.mjs';

const DEFINITION = {
  app: {
    entities: [{
      name: 'Product',
      label: '产品',
      fields: [
        { name: 'stockCode', label: '库存代码', type: 'text' },
        { name: 'name', label: '产品名称', type: 'text' },
        { name: 'description', label: '产品描述', type: 'longText' },
        { name: 'purchasePrice', label: '进货价格', type: 'currency' },
      ],
    }],
    views: [
      {
        id: 'dashboard', type: 'EntityList', entity: 'Product',
        columns: ['stockCode', 'name', 'purchasePrice'],
      },
      { id: 'product-form', type: 'EntityForm', entity: 'Product' },
    ],
    roles: { operator: { entities: { Product: { read: true, create: true, update: true, delete: true } } } },
  },
};

const stateOf = (id, text, contractKeys) => buildSemanticProofLedger(
  [{ id, text, source: 'user', contractKeys }], DEFINITION, {},
).requirements[0].state;

test('列表按它投影的列过滤 —— 没有 filterFields 声明也算数', () => {
  assert.equal(
    stateOf('prompt-000000000001', '支持按产品名称筛选产品列表',
      ['view:dashboard', 'entity:Product', 'field:Product.name']),
    'proved',
    'name 在 dashboard 的 columns 里，渲染器的搜索框就搜它',
  );
});

test('单记录表单不声明投影 = 全画，所以字段是被投影的', () => {
  assert.equal(
    stateOf('prompt-000000000002', '表单展示产品描述',
      ['view:product-form', 'entity:Product', 'field:Product.description']),
    'proved',
    'EntityForm 没有 columns，画的是实体的全部可填字段',
  );
});

test('集合面不适用「不声明即全画」—— columns 缺席时它只画默认投影', () => {
  const listOnly = {
    app: {
      ...DEFINITION.app,
      views: [{ id: 'dashboard', type: 'EntityList', entity: 'Product', columns: ['stockCode'] }],
    },
  };
  const row = buildSemanticProofLedger(
    [{
      id: 'prompt-000000000003', text: '列表展示产品描述', source: 'user',
      contractKeys: ['view:dashboard', 'entity:Product', 'field:Product.description'],
    }], listOnly, {},
  ).requirements[0];
  assert.notEqual(row.state, 'proved', 'description 不在这个列表的列里，不该被判成已投影');
});

test('「产品详细信息」不再被削成半截词，「A或B」被拆成两个字段名', () => {
  // 削成 `产品详细` 时它匹配不上任何字段标签，于是报 explicit field phrase 缺失。
  assert.equal(
    stateOf('prompt-000000000004', '详情页展示产品详细信息，进货价格',
      ['view:product-form', 'entity:Product', 'field:Product.purchasePrice']),
    'proved',
  );
  // `或` 不当分隔符时整条 `产品名称或库存代码` 匹配不上，拆开后两边都能匹配。
  assert.equal(
    stateOf('prompt-000000000005', '搜索：按产品名称或库存代码筛选',
      ['view:dashboard', 'entity:Product', 'field:Product.name']),
    'proved',
  );
});
