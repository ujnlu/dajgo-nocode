// 一个格子解析不了，不该带走整份导出。
//
// 实测（`light-web-b-only-01` 号码生成产品）：批次列表声明了一列 `autonumber`，值是
// `GEN-0001`。`isNumericField('autonumber')` 为真（右对齐用的那张表里有它），于是导出把
// 编号交给 `xlsxNumericValue`，它抛 `Spreadsheet numbers must be finite`，整个 `exportXlsx`
// 落进 catch，页面只回一句「无法导出 Excel，请重试。」——按钮画着、点得动、一次也没成功过，
// 控制台干净，CSV 那条路同样的数据却是好的。
import assert from 'node:assert/strict';
import test from 'node:test';
import { buildXlsx, xlsxNumericCell, xlsxNumericValue } from '../template-fragment/structures/xlsx-export.ts';

test('a formatted document number is not a spreadsheet number', () => {
  // 判据的另一半：`xlsxNumericValue` 该继续抛，数字格子里不该出现 `GEN-0001`。
  assert.throws(() => xlsxNumericValue('GEN-0001'));
  assert.equal(xlsxNumericCell('GEN-0001', 'GEN-0001'), 'GEN-0001');
});

test('a numeric cell still exports as a number, and blanks stay blank', () => {
  assert.equal(xlsxNumericCell(42, '42'), 42);
  assert.equal(xlsxNumericCell('1,250', '1,250'), 1250);
  assert.equal(xlsxNumericCell(null, ''), '');
  assert.equal(xlsxNumericCell(undefined, ''), '');
});

test('one unparseable cell leaves the rest of the sheet intact', () => {
  const rows = [
    ['GEN-0001', 8, '已完成'],
    ['GEN-0002', 6, '已完成'],
  ].map(row => [xlsxNumericCell(row[0], String(row[0])), xlsxNumericCell(row[1], String(row[1])), row[2]]);
  const bytes = buildXlsx(['批次编号', '生成数量', '状态'], rows);
  assert.equal(bytes[0], 0x50);
  assert.equal(bytes[1], 0x4b);
  const raw = Buffer.from(bytes).toString('latin1');
  assert.ok(raw.includes('xl/worksheets/sheet1.xml'));
  assert.ok(bytes.length > 500);
});

test('the list view exports an autonumber column as text rather than handing it to the numeric path', async () => {
  const { readFile } = await import('node:fs/promises');
  const source = await readFile(
    new URL('../template-fragment/structures/entity-list-view.tsx', import.meta.url), 'utf8');
  assert.ok(/autonumber/u.test(source),
    'the export path must name the identifier type it keeps as text');
  assert.ok(!/xlsxNumericValue\(/u.test(source),
    'a throwing numeric conversion must not sit in the export row mapping');
});
