// 读时计算的列不进种子。
//
// 实测的病灶:一个 `sum` rollup 被种成 76.5,页面按子行算出 15,而 fixtures / fixture-quality /
// business-score 三道门只看展示值,全绿。此前 `derived` / `rollup` / `formula` 的过滤只在
// `overlayCarriedValues`(盖回旧计划)与 `narrowEmptyColumns`(列投影)两处生效,主生成路径
// `valueForField` 没有这道闸,`derivedColumns()` 的唯一消费者是评分豁免。
//
// 判据是**键不存在**,不是 `null`:`demo-fixtures.ts` 按键过滤,`null` 是「有人答了空」。
//
// 不摘的三种也在这里钉住,理由见 `derived-columns.mjs` 的文件尾:编号列运行时只对真实创建
// 盖章且是主字段(种子加载器丢掉没有主字段的整行);workflow 写的列 `seededWorkflowValues`
// 只补空格;主字段与状态列是种子自己的事实。
import assert from 'node:assert/strict';
import test from 'node:test';
import { mkdir, readFile, writeFile } from 'node:fs/promises';
import path from 'node:path';
import { scratchDir } from './paths.mjs';
import {
  READ_TIME_DERIVATIONS, seedSkippedColumns, stripSeedDerivedValues,
} from '../scripts/lib/derived-columns.mjs';
import { planFixtures, reviewShardNote } from '../scripts/fixtures.mjs';

const definition = {
  app: {
    entities: [
      {
        name: 'Order',
        primaryField: 'orderNo',
        fields: [
          { name: 'orderNo', type: 'text', sourceType: 'autonumber', autonumberFormat: { prefix: 'ORD', separator: '-', padding: 4 } },
          { name: 'status', type: 'select', options: ['open', 'closed'] },
          { name: 'amount', type: 'currency' },
          { name: 'lineTotal', type: 'number', rollup: { entity: 'OrderLine', via: 'order', aggregate: 'sum', field: 'qty' }, derived: true },
          { name: 'withTax', type: 'currency', formula: 'amount * 1.13', derived: true },
          { name: 'slug', type: 'text', valueTemplate: '{{ $record.orderNo | slug }}' },
          { name: 'approvedAt', type: 'datetime', derived: true },
          { name: 'ticket', type: 'text', sourceType: 'autonumber' },
        ],
      },
    ],
    workflows: [
      { trigger: { type: 'state_changed', entity: 'Order' }, steps: [{ type: 'update_record', values: { approvedAt: '{{ $now }}' } }] },
    ],
  },
};
// 投影后的契约只剩 `derived: true`;`grandTotal` 只在这一侧声明,定义那边没有。
const contract = {
  entities: [{
    name: 'Order',
    fields: [
      { name: 'orderNo', type: 'text' },
      { name: 'lineTotal', type: 'number', derived: true },
      { name: 'withTax', type: 'currency', derived: true },
      { name: 'grandTotal', type: 'currency', derived: true },
      { name: 'createdBy', type: 'text', generatedOnCreate: true, derived: true },
    ],
  }],
};

test('seedSkippedColumns:读时计算的四种进集合,编号 / workflow 写的 / 建时生成的不进', () => {
  const skipped = seedSkippedColumns(definition, contract);
  assert.deepEqual([...skipped.get('Order')].sort(), ['grandTotal', 'lineTotal', 'slug', 'withTax']);
  assert.deepEqual([...READ_TIME_DERIVATIONS].sort(), ['derived', 'formula', 'rollup', 'valueTemplate']);
  // 只给一边也能答:定义缺席时读契约,契约缺席时读定义。
  assert.deepEqual([...seedSkippedColumns(null, contract).get('Order')].sort(), ['grandTotal', 'lineTotal', 'withTax']);
  assert.deepEqual([...seedSkippedColumns(definition, null).get('Order')].sort(), ['lineTotal', 'slug', 'withTax']);
  assert.equal(seedSkippedColumns(null, null).size, 0);
});

test('stripSeedDerivedValues:删键不写 null,主字段与状态列不动,每列报一条', () => {
  const skipped = new Map([['Order', new Set(['lineTotal', 'withTax', 'orderNo', 'status'])]]);
  const entries = [{
    entity: 'Order', identityField: 'orderNo', stateField: 'status',
    records: [
      { orderNo: 'ORD-0001', status: 'open', amount: 100, lineTotal: 76.5, withTax: 113 },
      { orderNo: 'ORD-0002', status: 'closed', amount: 200, lineTotal: 3 },
      { orderNo: 'ORD-0003', status: 'open', amount: 300 },
    ],
  }, { entity: 'Other', records: [{ name: 'x', lineTotal: 1 }] }];
  const stripped = stripSeedDerivedValues(entries, skipped, entry => [entry.identityField, entry.stateField]);
  assert.deepEqual(stripped.sort(), ['Order.lineTotal', 'Order.withTax']);
  for (const record of entries[0].records) {
    assert.equal('lineTotal' in record, false, JSON.stringify(record));
    assert.equal('withTax' in record, false, JSON.stringify(record));
    assert.ok(record.orderNo && record.status && record.amount);
  }
  assert.deepEqual(entries[1].records, [{ name: 'x', lineTotal: 1 }], '没在集合里的实体一个键都不碰');
});

test('审校分片的说明不再把派生列列进「加回键」的名单', () => {
  const fields = [
    { name: 'orderNo', type: 'text' },
    { name: 'lineTotal', type: 'number', derived: true },
    { name: 'memo', type: 'longtext' },
  ];
  const note = reviewShardNote({ entity: 'Order', identityField: 'orderNo' }, fields, [{ orderNo: 'ORD-0001' }]);
  assert.match(note, /computed by the server on every read[^.]*\(lineTotal\)/u);
  assert.match(note, /carry no key on any record \(memo\)/u);
  assert.doesNotMatch(note, /carry no key on any record \([^)]*lineTotal/u);
});

test('真跑 planFixtures:sum rollup 与 formula 列在种子上不存在,编号列与普通列照常', async () => {
  const root = await scratchDir('seed-derived-planner-');
  const entities = [
    {
      name: 'Order', label: 'Order', primaryField: 'orderNo',
      fields: [
        { name: 'orderNo', label: 'Order no', type: 'text', sourceType: 'autonumber', autonumberFormat: { prefix: 'ORD', separator: '-', padding: 4 } },
        // `required`:非必填的自由文本在词表答不上时刻意缺席（见 `valueForField`），这里要的是一列普通值。
        { name: 'customer', label: 'Customer', type: 'text', required: true },
        { name: 'amount', label: 'Amount', type: 'currency' },
        { name: 'paid', label: 'Paid', type: 'currency' },
        { name: 'lineTotal', label: 'Line total', type: 'number', rollup: { entity: 'OrderLine', via: 'order', aggregate: 'sum', field: 'qty' }, derived: true },
        { name: 'withTax', label: 'With tax', type: 'currency', formula: 'amount * 1.13', derived: true },
      ],
    },
    {
      name: 'OrderLine', label: 'Order line', primaryField: 'sku',
      fields: [
        { name: 'sku', label: 'SKU', type: 'text' },
        { name: 'order', label: 'Order', type: 'relation', relationEntity: 'Order' },
        { name: 'qty', label: 'Quantity', type: 'number' },
      ],
    },
  ];
  const views = entities.map(entity => ({
    id: `${entity.name}-list`, title: entity.label, type: 'ListView', entity: entity.name, path: `/${entity.name.toLowerCase()}`,
  }));
  const app = {
    name: 'Orders', locale: 'en', entities, views, actions: [], queries: [], workflows: [], stateMachines: [], policies: [], navigation: [],
    roles: { defaultRole: 'operator', roles: { operator: { access: '*' } } },
    rules: { validation: { paidCap: { entity: 'Order', type: 'validation', effect: { refuse: 'record.paid > record.amount', message: 'paid over amount' } } } },
  };
  await mkdir(path.join(root, 'industry'), { recursive: true });
  await mkdir(path.join(root, 'client/src'), { recursive: true });
  await writeFile(path.join(root, 'industry/final-app-definition.json'), JSON.stringify({ id: 'orders', version: 1, audience: 'tob', app }));
  // 投影:`rollup` / `formula` 折成 `derived: true`,`sourceType` 丢掉 —— 与 `projectContract` 同形。
  const projected = {
    ...app,
    id: 'orders',
    entities: entities.map(entity => ({
      ...entity,
      fields: entity.fields.map(({ rollup, formula, sourceType, autonumberFormat, ...field }) => field),
    })),
  };
  await writeFile(path.join(root, 'client/src/contract.ts'), `export const CONTRACT: AppContract = ${JSON.stringify(projected, null, 2)} as const;\n`);
  const result = await planFixtures(root);
  assert.equal(result.status, 'planned', JSON.stringify(result));
  assert.deepEqual([...result.derivedSkipped].sort(), ['Order.lineTotal', 'Order.withTax']);
  const planned = JSON.parse(await readFile(path.join(root, 'industry/planning-response.json'), 'utf8')).fixtures;
  const orders = planned.entities.find(entry => entry.entity === 'Order').records;
  assert.ok(orders.length >= 2);
  orders.forEach((record, index) => {
    assert.equal('lineTotal' in record, false, `rollup 列进了种子:${JSON.stringify(record)}`);
    assert.equal('withTax' in record, false, `formula 列进了种子:${JSON.stringify(record)}`);
    assert.equal(record.orderNo, `ORD-${String(index + 1).padStart(4, '0')}`, '编号列是主字段,种子必须自己写');
    assert.equal(typeof record.customer, 'string');
    assert.equal(typeof record.amount, 'number');
    // 契约的守恒在计划里就成立,不是落库后再被自己的不变量挡住。
    assert.ok(record.paid <= record.amount, `paid ${record.paid} > amount ${record.amount}`);
  });
  const lines = planned.entities.find(entry => entry.entity === 'OrderLine').records;
  assert.ok(lines.length >= 2);
  const orderNos = new Set(orders.map(record => record.orderNo));
  for (const line of lines) {
    assert.ok(orderNos.has(line.order), `关系值 ${line.order} 不是任何一张单的编号`);
    assert.equal(typeof line.qty, 'number');
  }
});
