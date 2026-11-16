import test from 'node:test';
import assert from 'node:assert/strict';

test('the first worksheet is converted to the CSV planning shape', async () => {
  const { parseWorkbook } = await import('../template-fragment/structures/xlsx-import.ts');
  const fake = {
    read: () => ({ SheetNames: ['费用', '隐藏'], Sheets: { 费用: { marker: true } } }),
    utils: {
      sheet_to_json: () => [
        ['姓名', '金额'],
        ['张三', 1980],
        ['李四', 0],
      ],
    },
  };
  const parsed = await parseWorkbook(new Uint8Array([1, 2, 3]), { xlsx: fake });
  assert.deepEqual(parsed, {
    header: ['姓名', '金额'],
    rows: [['张三', '1980'], ['李四', '0']],
    sheets: ['费用', '隐藏'],
    warnings: ['workbook has 2 worksheets; imported the first: 费用'],
  });
});
test('an empty workbook is refused instead of producing an empty receipt', async () => {
  const { parseWorkbook } = await import('../template-fragment/structures/xlsx-import.ts');
  const fake = {
    read: () => ({ SheetNames: [], Sheets: {} }),
    utils: { sheet_to_json: () => [] },
  };
  await assert.rejects(
    () => parseWorkbook(new Uint8Array(), { xlsx: fake }),
    /contains no worksheet/u,
  );
});
