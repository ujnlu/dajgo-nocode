export type ImportTable = {
  header: string[];
  rows: string[][];
  warnings: string[];
  /** 工作簿里所有工作表的名字;读的是第一张。 */
  sheets?: string[];
};

type XlsxLike = {
  read(bytes: Uint8Array, options: Record<string, unknown>): {
    SheetNames: string[];
    Sheets: Record<string, unknown>;
  };
  utils: {
    sheet_to_json(sheet: unknown, options: Record<string, unknown>): unknown[][];
  };
};

function stringCell(value: unknown): string {
  if (value === null || value === undefined) return '';
  if (value instanceof Date) return value.toISOString();
  return String(value);
}
export async function parseWorkbook(
  bytes: Uint8Array,
  options: { xlsx?: XlsxLike } = {},
): Promise<ImportTable> {
  const xlsx = options.xlsx ?? await import('xlsx') as unknown as XlsxLike;
  const workbook = xlsx.read(bytes, { type: 'array', cellDates: true });
  const first = workbook.SheetNames[0];
  if (!first || !workbook.Sheets[first]) throw new Error('workbook contains no worksheet');
  const matrix = xlsx.utils.sheet_to_json(workbook.Sheets[first], {
    header: 1,
    raw: true,
    defval: '',
  });
  if (matrix.length === 0) throw new Error('worksheet contains no rows');
  const header = (matrix[0] ?? []).map(stringCell);
  if (header.every(value => value.trim() === '')) throw new Error('worksheet contains no header');
  const rows = matrix.slice(1)
    .map(row => header.map((_, index) => stringCell(row[index])))
    .filter(row => row.some(value => value.trim() !== ''));
  return {
    header,
    rows,
    sheets: [...workbook.SheetNames],
    warnings: workbook.SheetNames.length > 1
      ? [`workbook has ${workbook.SheetNames.length} worksheets; imported the first: ${first}`]
      : [],
  };
}
