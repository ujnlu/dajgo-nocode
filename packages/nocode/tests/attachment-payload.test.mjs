import assert from 'node:assert/strict';
import test from 'node:test';
import { attachmentEntities } from '../scripts/attachment-payload.mjs';

// 一次附件运行里最贵的一步是转写：24 个文件 297 列，逐个起字段名。交付回来的那次给 5 个文件
// 手写了一张 ~50 条的对照表，另外 19 个回落成 `column01…column17`——于是 18 个实体被
// `WARNING_BUCKET_ENTITIES` 判成 bucket，冲着一个照着指引做事的作者。
//
// 对照表语料里本来就有：3,423 个字段标签带着商定好的英文名。
const dictionary = new Map([['数量', 'quantity'], ['名称', 'name'], ['单价', 'unitPrice'],
  ['总成本', 'totalCost'], ['备注', 'notes'], ['分类', 'category']]);

const file = (path, columns) => ({ path, columns });
const col = (name, nonEmpty, inferredType) => ({ name, nonEmpty, inferredType });

test('语料给得出名字的列，用语料的名字', () => {
  const { entities } = attachmentEntities({ files: [file('snacks.csv', [
    col('名称', 3), col('数量', 3, 'number'), col('单价', 3, 'number'),
  ])] }, dictionary);
  assert.deepEqual(entities[0].fields.map(f => f.name), ['name', 'quantity', 'unitPrice']);
});

// 兜底不能是编号——编号正是这个模块存在的理由。
test('语料答不上的列转写成词，不是 column01', () => {
  const { entities, unresolved } = attachmentEntities({ files: [file('x.csv', [
    col('购买日期', 2), col('员工状态', 2), col('办公地点', 2),
  ])] }, dictionary);
  assert.deepEqual(entities[0].fields.map(f => f.name),
    ['purchaseDate', 'employeeStatus', 'officeLocation']);
  assert.equal(unresolved.length, 3, '转写出来的名字要报出去让人核对');
});

test('全空的列一个字段都不给', () => {
  const { entities, skippedEmpty } = attachmentEntities({ files: [file('y.csv', [
    col('名称', 3), col('', 0), col('unnamed_1', 0), col('备注', 0),
  ])] }, dictionary);
  assert.deepEqual(entities[0].fields.map(f => f.name), ['name']);
  assert.equal(skippedEmpty, 3);
});

test('同名列各得一个字段，不互相顶掉', () => {
  const { entities } = attachmentEntities({ files: [file('z.csv', [
    col('入职日期', 2), col('入职日期', 2),
  ])] }, new Map());
  const names = entities[0].fields.map(f => f.name);
  assert.equal(new Set(names).size, 2, '两列两个字段——一份台账真的带过两个入职日期');
});

// 金额和计数的区别在标签上，不在 inferredType 上：两者都是 number。
test('金额类的数字列给 currency，计数类给 number', () => {
  const { entities } = attachmentEntities({ files: [file('w.csv', [
    col('总价', 2, 'number'), col('数量', 2, 'number'), col('安装费', 2, 'number'),
  ])] }, new Map());
  assert.deepEqual(entities[0].fields.map(f => f.type), ['currency', 'number', 'currency']);
});

test('台账默认允许身份重复，因为它天然会重', () => {
  const { entities } = attachmentEntities({ files: [file('v.csv', [col('名称', 2)])] }, dictionary);
  assert.equal(entities[0].primaryFieldRepeats, true);
});

test('一列都没有的文件不产出空实体', () => {
  const { entities } = attachmentEntities({ files: [file('empty.csv', [col('a', 0)])] }, new Map());
  assert.deepEqual(entities, []);
});

// `brief` 和 `data` 把剖面写在同一个路径上，形状却不同：前者每列一个对象，后者是
// `columnDigests[]` 里的一行字符串。后跑的覆盖先跑的，所以只认一种形状的读取端，会在
// 「先 data、再来取列」时静默返回零个字段——实测就是这么撞上的。
test('data 写的 columnDigests 也认得', () => {
  const { entities, skippedEmpty } = attachmentEntities({ files: [{
    path: 'stats.csv',
    columnDigests: [
      '购买日期 string 105/105 60u',
      '数量 number 91/105 52u',
      '总成本 number 91/105 76u',
      'unnamed_1 empty 0/105 0u',
    ],
  }] }, dictionary);
  assert.deepEqual(entities[0].fields.map(f => f.name), ['purchaseDate', 'quantity', 'totalCost']);
  assert.equal(entities[0].fields[1].type, 'number');
  assert.equal(entities[0].fields[2].type, 'currency');
  assert.equal(skippedEmpty, 1);
});

// 名字里带空格的列，从右往左解析才不会把名字切掉。
test('列名里有空格时仍然解析得对', () => {
  const { entities } = attachmentEntities({ files: [{
    path: 'a.csv', columnDigests: ['unit cost 2024 number 3/3 3u'],
  }] }, new Map());
  assert.equal(entities[0].fields[0].label, 'unit cost 2024');
});

// 摘要的尾巴不是定长的：唯一列后面还跟一个 `unique`。按位置数会把名字切成 `购买日期 date`，
// 把填充读成 `3u`。实测在真实剖面上撞到过。
test('带 unique 标记的 digest 不会把名字切掉', () => {
  const { entities, skippedEmpty } = attachmentEntities({ files: [{
    path: 'b.csv',
    columnDigests: [
      '购买日期 date 3/3 3u unique',
      '分类 string 3/3 2u',
      '备注 empty 0/3 0u',
    ],
  }] }, new Map([['分类', 'category']]));
  assert.deepEqual(entities[0].fields.map(f => f.label), ['购买日期', '分类']);
  assert.deepEqual(entities[0].fields.map(f => f.name), ['purchaseDate', 'category']);
  assert.equal(skippedEmpty, 1);
});
