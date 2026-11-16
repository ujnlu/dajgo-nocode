import assert from 'node:assert/strict';
import test from 'node:test';

// PRD 里指向另一张表的列,编译成 `relation`。
//
// `BY_DECLARED` 的类型词表里从来没有 relation —— string/number/date/boolean/enum/json,就这些。
// 于是 PRD 产出的产品表达不出父子关系:一张行项表写着「所属销售单」,编译出来是自由文本列,
// 而渲染器整套关系机制(RelationLabels、useRelationOptions、详情页的反向关联子面板)对这类
// 产品全是够不着的死代码。一份 nocode 产物被判的 blocker `sale.composition-ui-missing`
// (新建销售只有一个产品下拉和一个总额)是它的正面。
const { prdEntities, prdReferencedEntity } = await import('../scripts/prd-payload.mjs');

const table = (label, id, rows) => `\n### ${label} · \`${id}\`\n\n`
  + '| 字段 | 类型 | 必填 | 标识 | 敏感级别 | 定义 |\n|---|---|---:|---:|---|---|\n'
  + rows.map(([n, t]) => `| \`${n}\` | ${t} | 否 | 否 | internal | 说明。 |`).join('\n') + '\n';
const doc = '## 7. 核心实体与字段\n'
  + table('销售单', 'entity-sale', [['单号', 'string'], ['客户姓名', 'string'], ['所属门店', 'string']])
  + table('门店', 'entity-branch', [['门店名称', 'string']])
  + table('销售行', 'entity-sale-line', [['销售单', 'string'], ['商品编号', 'string'], ['数量', 'integer']])
  + table('商品', 'entity-product', [['商品名称', 'string']]);
const typed = () => Object.fromEntries(prdEntities(doc).map(e =>
  [e.name, Object.fromEntries(e.fields.map(f => [f.label, f.relationEntity ?? f.type]))]));

test('三种引用写法都认得:前缀、裸实体名、ID 后缀', () => {
  const t = typed();
  assert.equal(t.Sale['所属门店'], 'Branch', '所属X');
  assert.equal(t.SaleLine['销售单'], 'Sale', '裸实体名——行项指向父单,组合就是靠这一条');
  assert.equal(t.SaleLine['商品编号'], 'Product', 'X编号');
});

test('含实体名但不是引用的列,保持原样', () => {
  const t = typed();
  // 这一条是整条规则的成败所在。只要改成「标签里出现了实体名就算引用」,`客户姓名` 会变成
  // 指向客户的关系,而它存的是一个名字 —— 那不是把列修好,是把语义改掉。
  assert.equal(t.Sale['客户姓名'], 'text', '姓名不是引用后缀');
  assert.equal(t.Branch['门店名称'], 'text', '实体自己的名字列不是指向自己的引用');
  assert.equal(t.SaleLine['数量'], 'number', '普通字段不受影响');
});

test('目标解析不出来就什么都不做', () => {
  const declared = [{ id: 'entity-branch', label: '门店' }];
  assert.equal(prdReferencedEntity('所属供应商', 'entity-sale', declared), null,
    '供应商这张表没声明过,这一列还是文本');
  assert.equal(prdReferencedEntity('所属门店', 'entity-branch', declared), null,
    '一张表引用自己不是组合,是自指');
  assert.equal(prdReferencedEntity('', 'entity-sale', declared), null);
});

test('引用的表在文档里后出现也认得出来', () => {
  // 行项表排在父单表前面的文档是常见的。一趟边建边比会解析不出一半的关系。
  const reversed = '## 7. 核心实体与字段\n'
    + table('销售行', 'entity-sale-line', [['销售单', 'string']])
    + table('销售单', 'entity-sale', [['单号', 'string']]);
  const line = prdEntities(reversed).find(e => e.name === 'SaleLine');
  assert.equal(line.fields.find(f => f.label === '销售单').relationEntity, 'Sale');
});

// 英文 PRD 的引用写法。
//
// 上面那半只认中文,而英文文档里 `Sale ID`、`Related Product`、`Product Code` 一个都不认 ——
// 修了一半的洞和没修一样:英文 PRD 产出的产品照旧没有父子关系。
const EN = [
  { id: 'entity-sale', label: 'Sale' },
  { id: 'entity-product', label: 'Product' },
  { id: 'entity-customer', label: 'Customer' },
];
const ref = label => prdReferencedEntity(label, 'entity-sale-line', EN);

test('英文三种拼法都收:空格、下划线、驼峰', () => {
  for (const label of ['Sale ID', 'SaleId', 'sale_id', 'SALE_ID']) {
    assert.equal(ref(label), 'entity-sale', label);
  }
});

test('英文前后缀词表', () => {
  assert.equal(ref('Related Product'), 'entity-product');
  assert.equal(ref('Parent Sale'), 'entity-sale');
  assert.equal(ref('Product Code'), 'entity-product');
  assert.equal(ref('Customer'), 'entity-customer', '裸实体名本身就是引用');
});

test('英文侧的非误报,和中文侧是同一条界线', () => {
  // `Customer Name` 存的是名字不是引用。这一条破了,整条规则就从「修列」变成「改语义」。
  assert.equal(ref('Customer Name'), null);
  assert.equal(ref('Sales Total'), null, '实体名后面跟的不是允许后缀');
  assert.equal(ref('Product Description'), null);
});

test('恰好和实体同名的管理列不算引用', () => {
  // 大小写不敏感是英文侧必须的,代价是这个窄口子:实体叫 `Order` 时,另一张表上的 `order`
  // (排序列)会被判成指向它。中文侧 `排序` 早有 HOUSEKEEPING_LABEL 挡着,英文侧原本没有。
  const d = [{ id: 'entity-order', label: 'Order' }, { id: 'entity-status', label: 'Status' }];
  assert.equal(prdReferencedEntity('order', 'entity-item', d), null, '排序列不是外键');
  assert.equal(prdReferencedEntity('Status', 'entity-item', d), null);
  // 但带了引用前后缀就仍然是引用 —— 挡的是裸词,不是这个实体。
  assert.equal(prdReferencedEntity('Order ID', 'entity-item', d), 'entity-order');
  assert.equal(prdReferencedEntity('所属Order', 'entity-item', d), 'entity-order');
});
