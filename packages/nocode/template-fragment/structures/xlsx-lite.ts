// 不依赖任何库的 .xlsx 读取:只读第一张工作表的单元格文本。
//
// 为什么要有它:`xlsx-import.ts` 用的 SheetJS 是按需装的能力包(`import.xlsx`),没选那项能力的
// 产品里没有这个模块,而数据助手的回形针对每个产品都在 —— 一份 Excel 拖进来只得到一句
// 「请另存为 CSV」是把活推回给人。一个 .xlsx 就是一个 zip,里面是几份 XML;浏览器自带
// `DecompressionStream('deflate-raw')`,剩下的是认识 `<c r="A1" t="s"><v>0</v></c>` 这几种写法。
//
// 不做的事:公式重算(读缓存值)、日期序列号转日期(按数字给出,导入校验会指出来)、合并单元格、
// 第二张及以后的工作表(名字放进 `warnings`)。够导入一张表;要更多,装 `import.xlsx`。

export type LiteTable = { header: string[]; rows: string[][]; warnings: string[]; sheets: string[] };

export type ZipEntry = { name: string; method: number; compressedSize: number; offset: number };

export function readCentralDirectory(bytes: Uint8Array): ZipEntry[] {
  const view = new DataView(bytes.buffer, bytes.byteOffset, bytes.byteLength);
  // EOCD 在文件末尾,签名 0x06054b50;注释最长 65535 字节,从尾往前找。
  let eocd = -1;
  for (let i = bytes.length - 22; i >= Math.max(0, bytes.length - 22 - 65535); i--) {
    if (view.getUint32(i, true) === 0x06054b50) { eocd = i; break; }
  }
  if (eocd < 0) throw new Error('not a zip file');
  const count = view.getUint16(eocd + 10, true);
  let pointer = view.getUint32(eocd + 16, true);
  const entries: ZipEntry[] = [];
  const decoder = new TextDecoder();
  for (let n = 0; n < count; n++) {
    if (view.getUint32(pointer, true) !== 0x02014b50) throw new Error('bad central directory');
    const method = view.getUint16(pointer + 10, true);
    const compressedSize = view.getUint32(pointer + 20, true);
    const nameLength = view.getUint16(pointer + 28, true);
    const extraLength = view.getUint16(pointer + 30, true);
    const commentLength = view.getUint16(pointer + 32, true);
    const offset = view.getUint32(pointer + 42, true);
    const name = decoder.decode(bytes.subarray(pointer + 46, pointer + 46 + nameLength));
    entries.push({ name, method, compressedSize, offset });
    pointer += 46 + nameLength + extraLength + commentLength;
  }
  return entries;
}

async function inflate(data: Uint8Array): Promise<Uint8Array> {
  const stream = new Blob([data as BlobPart]).stream().pipeThrough(new DecompressionStream('deflate-raw'));
  return new Uint8Array(await new Response(stream).arrayBuffer());
}

export async function readEntry(bytes: Uint8Array, entry: ZipEntry): Promise<string> {
  const view = new DataView(bytes.buffer, bytes.byteOffset, bytes.byteLength);
  if (view.getUint32(entry.offset, true) !== 0x04034b50) throw new Error('bad local header');
  const nameLength = view.getUint16(entry.offset + 26, true);
  const extraLength = view.getUint16(entry.offset + 28, true);
  const start = entry.offset + 30 + nameLength + extraLength;
  const raw = bytes.subarray(start, start + entry.compressedSize);
  const data = entry.method === 8 ? await inflate(raw) : entry.method === 0 ? raw : null;
  if (!data) throw new Error(`unsupported zip compression ${entry.method}`);
  return new TextDecoder().decode(data);
}

export const unescapeXml = (text: string) => text
  .replace(/&lt;/gu, '<').replace(/&gt;/gu, '>').replace(/&quot;/gu, '"').replace(/&apos;/gu, "'")
  .replace(/&#x([0-9a-fA-F]+);/gu, (_, hex) => String.fromCodePoint(parseInt(hex, 16)))
  .replace(/&#(\d+);/gu, (_, dec) => String.fromCodePoint(Number(dec)))
  .replace(/&amp;/gu, '&');

/** `<si>` 里可能是一个 `<t>`,也可能是多个 `<r><t>` 富文本段;拼起来就是那个字符串。 */
function parseSharedStrings(xml: string): string[] {
  const strings: string[] = [];
  for (const [, body] of xml.matchAll(/<si>([\s\S]*?)<\/si>/gu)) {
    strings.push([...body.matchAll(/<t(?:\s[^>]*)?>([\s\S]*?)<\/t>/gu)].map(match => unescapeXml(match[1])).join(''));
  }
  return strings;
}

function columnIndex(ref: string): number {
  const letters = /^[A-Z]+/u.exec(ref)?.[0] ?? 'A';
  let index = 0;
  for (const char of letters) index = index * 26 + (char.charCodeAt(0) - 64);
  return index - 1;
}

function parseSheet(xml: string, shared: string[]): string[][] {
  const rows: string[][] = [];
  for (const [, rowBody] of xml.matchAll(/<row(?:\s[^>]*)?>([\s\S]*?)<\/row>/gu)) {
    const cells: string[] = [];
    for (const match of rowBody.matchAll(/<c\s([^>]*?)(?:\/>|>([\s\S]*?)<\/c>)/gu)) {
      const attributes = match[1];
      const body = match[2] ?? '';
      const ref = /\br="([A-Z]+)\d+"/u.exec(attributes)?.[1] ?? '';
      const type = /\bt="([^"]+)"/u.exec(attributes)?.[1] ?? '';
      const index = ref ? columnIndex(ref) : cells.length;
      let value = '';
      if (type === 's') {
        const at = Number(/<v>([\s\S]*?)<\/v>/u.exec(body)?.[1] ?? '');
        value = shared[at] ?? '';
      } else if (type === 'inlineStr') {
        value = [...body.matchAll(/<t(?:\s[^>]*)?>([\s\S]*?)<\/t>/gu)].map(item => unescapeXml(item[1])).join('');
      } else if (type === 'b') {
        value = /<v>1<\/v>/u.test(body) ? 'TRUE' : 'FALSE';
      } else {
        value = unescapeXml(/<v>([\s\S]*?)<\/v>/u.exec(body)?.[1] ?? '');
      }
      while (cells.length < index) cells.push('');
      cells[index] = value;
    }
    rows.push(cells);
  }
  return rows;
}

export async function parseXlsxLite(bytes: Uint8Array): Promise<LiteTable> {
  const entries = readCentralDirectory(bytes);
  const byName = new Map(entries.map(entry => [entry.name, entry]));
  const workbookEntry = byName.get('xl/workbook.xml');
  if (!workbookEntry) throw new Error('workbook.xml missing: not an .xlsx');
  const workbook = await readEntry(bytes, workbookEntry);
  const sheets = [...workbook.matchAll(/<sheet\s[^>]*?name="([^"]*)"[^>]*?r:id="([^"]+)"/gu)].map(match => ({ name: unescapeXml(match[1]), rid: match[2] }));
  if (!sheets.length) throw new Error('workbook contains no worksheet');
  const relsEntry = byName.get('xl/_rels/workbook.xml.rels');
  const rels = relsEntry ? await readEntry(bytes, relsEntry) : '';
  const target = new RegExp(`<Relationship\\s[^>]*?Id="${sheets[0].rid}"[^>]*?Target="([^"]+)"`, 'u').exec(rels)?.[1]
    ?? new RegExp(`<Relationship\\s[^>]*?Target="([^"]+)"[^>]*?Id="${sheets[0].rid}"`, 'u').exec(rels)?.[1]
    ?? 'worksheets/sheet1.xml';
  const sheetPath = target.startsWith('/') ? target.slice(1) : `xl/${target.replace(/^\.\//u, '')}`;
  const sheetEntry = byName.get(sheetPath) ?? byName.get('xl/worksheets/sheet1.xml');
  if (!sheetEntry) throw new Error(`worksheet ${sheetPath} missing`);
  const sharedEntry = byName.get('xl/sharedStrings.xml');
  const shared = sharedEntry ? parseSharedStrings(await readEntry(bytes, sharedEntry)) : [];
  const matrix = parseSheet(await readEntry(bytes, sheetEntry), shared);
  if (!matrix.length) throw new Error('worksheet contains no rows');
  const width = Math.max(...matrix.map(row => row.length));
  const header = Array.from({ length: width }, (_, index) => (matrix[0][index] ?? '').trim());
  if (header.every(value => value === '')) throw new Error('worksheet contains no header');
  const rows = matrix.slice(1)
    .map(row => header.map((_, index) => (row[index] ?? '').trim()))
    .filter(row => row.some(value => value !== ''));
  return {
    header, rows, sheets: sheets.map(sheet => sheet.name),
    warnings: sheets.length > 1 ? [`workbook has ${sheets.length} worksheets; imported the first: ${sheets[0].name} (others: ${sheets.slice(1).map(sheet => sheet.name).join(', ')})`] : [],
  };
}
