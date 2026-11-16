import assert from 'node:assert/strict';
import test from 'node:test';
import { columnInventory } from '../scripts/attachment-columns.mjs';

// 交付回来的那份 24 文件档案，`beverage-statistics.csv` 的真实剖面（列名与 nonEmpty 逐列照抄
// 自那次运行打印的 profile）：17 列里 5 列在 105 行上一个值都没有——是表格导出留下的空白，
// 不是「没有表头的真实列」。
//
// 旧的清单把这 9 个 unnamed 一起报成「需要各自的字段」，模型照做，于是这个实体变成了
// 「大部分是编号占位字段」，紧接着被 `WARNING_BUCKET_ENTITIES` 判成 bucket——冲着一个
// 照着指引做事的作者。
const BEVERAGE = {
  path: 'beverage-statistics.csv',
  rowCount: 105,
  columns: [
    { name: '购买日期', nonEmpty: 105 }, { name: '分类', nonEmpty: 91 },
    { name: '数量', nonEmpty: 91 }, { name: '总成本', nonEmpty: 91 },
    { name: '单位成本', nonEmpty: 91 }, { name: '数量合计/每月', nonEmpty: 44 },
    { name: '月总成本合计/每月', nonEmpty: 40 }, { name: '单位成本合计/每月', nonEmpty: 40 },
    { name: 'unnamed_1', nonEmpty: 0 }, { name: 'unnamed_2', nonEmpty: 0 },
    { name: 'unnamed_3', nonEmpty: 0 }, { name: 'unnamed_4', nonEmpty: 0 },
    { name: 'unnamed_5', nonEmpty: 0 }, { name: 'unnamed_6', nonEmpty: 18 },
    { name: 'unnamed_7', nonEmpty: 18 }, { name: 'unnamed_8', nonEmpty: 18 },
    { name: 'unnamed_9', nonEmpty: 12 },
  ],
};

test('全空的列不再被算成待声明的无表头列', () => {
  const [file] = columnInventory({ files: [BEVERAGE] }).files;
  assert.equal(file.columnCount, 17);
  // 9 → 4：unnamed_6..9 确实有值，是真实的无表头列；unnamed_1..5 一行都没有。
  assert.equal(file.unnamedColumns, 4);
  assert.deepEqual(file.emptyColumns,
    ['unnamed_1', 'unnamed_2', 'unnamed_3', 'unnamed_4', 'unnamed_5']);
});

// 有表头但整列为空，在屏幕上是同一个毛病：每条记录都空的那一列。
test('有表头的全空列也报出来', () => {
  const [file] = columnInventory({ files: [{
    path: 'x.csv', rowCount: 3,
    columns: [{ name: '名称', nonEmpty: 3 }, { name: '备注', nonEmpty: 0 }],
  }] }).files;
  assert.deepEqual(file.emptyColumns, ['备注']);
  assert.equal(file.unnamedColumns, undefined);
});

test('没有全空列的文件不多出这个键', () => {
  const [file] = columnInventory({ files: [{
    path: 'y.csv', rowCount: 2,
    columns: [{ name: '名称', nonEmpty: 2 }, { name: 'unnamed_1', nonEmpty: 2 }],
  }] }).files;
  assert.equal(file.emptyColumns, undefined);
  assert.equal(file.unnamedColumns, 1, '有值的无表头列仍然要声明字段');
});
