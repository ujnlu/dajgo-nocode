// 一张账表的下方要有合计行，而且是**每一个**能加的列各有一个。
//
// 出处是一份会计台账的验收:试算平衡表并排画着借方累计与贷方累计,整页要读的就是这两个数的
// 对照。页面顶部那条带子只加第一个数值列 ——「借方累计 · 合计 ¥22,400.00」——贷方那一列的
// 合计在这个产品的任何地方都没有,而判词逐字要求「在 debit 列和 credit 列下方应显示总计行」。
//
// 带子的「第一个赢」不是缺陷:一个飘在表上方的数字说不清自己属于哪一列,它的注释论证过这
// 一点。页脚里的单元格坐在自己那一列底下,那个歧义不存在,所以两处的判断本就不该相同。
import assert from 'node:assert/strict';
import { readFile } from 'node:fs/promises';
import path from 'node:path';
import test from 'node:test';
import { fileURLToPath } from 'node:url';
import { measureAggregate, measureTotal } from '../template-fragment/structures/measure-additivity.ts';

const ROOT = path.dirname(path.dirname(fileURLToPath(import.meta.url)));
const structure = name => readFile(path.join(ROOT, 'template-fragment/structures', name), 'utf8');

test('页脚为每一个可加列画一个合计，而不是只画第一个', async () => {
  const table = await structure('record-table.tsx');
  assert.match(table, /<TableFooter data-table-totals>/u, '没有合计行');
  assert.match(table, /measureFields\(columnFields\)/u, '只取第一个 measure 等于没修');
  // 加不起来的列一格都不占：费率、评分、每行单位不同的那种，`measureAggregate` 判它们是
  // 区间或平均。一个不该有的合计比没有合计更坏。
  assert.match(table, /measureAggregate\(field, columnFields, rows\) === 'sum'/u);
  // 合计要对得上眼前这些行，不是对得上筛选前的全集。
  assert.doesNotMatch(table.slice(table.indexOf('const totalled')), /measureTotal\(records,/u);
  assert.match(table, /measureTotal\(rows, field\.name\)/u);
  // 一行的时候不画。
  assert.match(table, /const totalled = rows\.length > 1/u);
});

test('合计单元格钉在自己那一列上，数值列右对齐', async () => {
  const table = await structure('record-table.tsx');
  const footer = table.slice(table.indexOf('<TableFooter'), table.indexOf('</TableFooter>'));
  // 逐列画一格 —— 少画一格，后面每一个合计都会错位到隔壁列。
  assert.match(footer, /columnFields\.map\(/u);
  assert.match(footer, /data-total-for=/u, 'QA 读不到哪一格是哪一列的合计');
  assert.match(footer, /isNumericField\(field\.type\) && 'text-end'/u);
  // 前导的勾选列、缩略图列和操作列各自留白，否则整行左移。
  for (const guard of ['{selection && <TableCell />}', '{thumbColumn && <TableCell />}',
    '{showActionsColumn && <TableCell />}']) {
    assert.ok(footer.includes(guard), `缺 ${guard}，合计会错位一列`);
  }
});

test('带子仍然只说一个数 —— 两处的判断不同是有意的', async () => {
  const band = await structure('collection-summary.tsx');
  assert.match(band, /export function measureFields\(/u);
  assert.match(band, /export function measureField\([\s\S]{0,200}?measureFields\(fields\)\[0\]/u,
    '带子应当复用同一张名单的第一项，而不是第二份筛选逻辑');
});

test('会计台账那两列真的加得出来', () => {
  const columns = [
    { name: 'debit', label: '借方累计', type: 'currency' },
    { name: 'credit', label: '贷方累计', type: 'currency' },
    { name: 'accountCode', label: '科目编码', type: 'text' },
  ];
  const rows = [
    { accountCode: 'ACC-0001', debit: 12000, credit: 0 },
    { accountCode: 'ACC-0002', debit: 900, credit: 12000 },
    { accountCode: 'ACC-0004', debit: 0, credit: 50000 },
  ];
  // 真代码里是 `measureFields` 先筛数值列，再按 `measureAggregate` 留下加得起来的。
  const summable = columns
    .filter(field => ['currency', 'number', 'integer', 'decimal'].includes(field.type))
    .filter(field => measureAggregate(field, columns, rows) === 'sum');
  assert.deepEqual(summable.map(field => field.name), ['debit', 'credit']);
  assert.equal(measureTotal(rows, 'debit'), 12900);
  assert.equal(measureTotal(rows, 'credit'), 62000);
});
