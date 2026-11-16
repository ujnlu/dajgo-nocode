// Emitted only when export.xlsx is selected. Other apps keep the built-in writer.
import { downloadXlsxBytes, xlsxCellValue } from './xlsx-export.ts';
import { normalizeXmlText } from './xml-text.ts';

type XlsxWriter = Pick<typeof import('xlsx'), 'utils' | 'write'>;

export async function buildXlsxWithSheetJs(
  headers: readonly string[], rows: readonly (readonly unknown[])[],
  options: { xlsx?: XlsxWriter } = {},
): Promise<Uint8Array> {
  if (headers.length > 16384 || rows.length > 1048575 || rows.some(row => row.length > 16384)) {
    throw new Error('Worksheet limit exceeded');
  }
  const cell = (value: unknown) => {
    const scalar = xlsxCellValue(value);
    return typeof scalar === 'string' ? normalizeXmlText(scalar) : scalar;
  };
  const data = [headers, ...rows].map(row => row.map(cell));
  const xlsx = options.xlsx ?? await import('xlsx');
  const workbook = xlsx.utils.book_new();
  xlsx.utils.book_append_sheet(workbook, xlsx.utils.aoa_to_sheet(data), 'Export');
  return new Uint8Array(xlsx.write(workbook, { bookType: 'xlsx', type: 'array' }));
}

export async function downloadXlsx(
  filename: string, headers: readonly string[], rows: readonly (readonly unknown[])[],
): Promise<void> {
  downloadXlsxBytes(filename, await buildXlsxWithSheetJs(headers, rows));
}
