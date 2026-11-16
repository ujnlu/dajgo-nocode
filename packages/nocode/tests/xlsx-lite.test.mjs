// 不依赖库的 .xlsx 读取:用 zlib 手搓一个真实的 xlsx(zip + XML),读出来的表要和写进去的一样。
import assert from 'node:assert/strict';
import test from 'node:test';
import { deflateRawSync } from 'node:zlib';
import { parseXlsxLite } from '../template-fragment/structures/xlsx-lite.ts';

function crc32(buf) {
  let crc = 0xFFFFFFFF;
  for (const byte of buf) { crc ^= byte; for (let k = 0; k < 8; k++) crc = crc & 1 ? (crc >>> 1) ^ 0xEDB88320 : crc >>> 1; }
  return (crc ^ 0xFFFFFFFF) >>> 0;
}
function zip(files) {
  const locals = []; const centrals = []; let offset = 0;
  for (const [name, text] of Object.entries(files)) {
    const raw = Buffer.from(text, 'utf8'); const data = deflateRawSync(raw); const nameBuf = Buffer.from(name);
    const local = Buffer.alloc(30); local.writeUInt32LE(0x04034b50, 0); local.writeUInt16LE(20, 4); local.writeUInt16LE(8, 8);
    local.writeUInt32LE(crc32(raw), 14); local.writeUInt32LE(data.length, 18); local.writeUInt32LE(raw.length, 22); local.writeUInt16LE(nameBuf.length, 26);
    const central = Buffer.alloc(46); central.writeUInt32LE(0x02014b50, 0); central.writeUInt16LE(8, 10); central.writeUInt32LE(crc32(raw), 16);
    central.writeUInt32LE(data.length, 20); central.writeUInt32LE(raw.length, 24); central.writeUInt16LE(nameBuf.length, 28); central.writeUInt32LE(offset, 42);
    locals.push(local, nameBuf, data); centrals.push(central, nameBuf); offset += local.length + nameBuf.length + data.length;
  }
  const cd = Buffer.concat(centrals);
  const eocd = Buffer.alloc(22); eocd.writeUInt32LE(0x06054b50, 0); eocd.writeUInt16LE(centrals.length / 2, 8); eocd.writeUInt16LE(centrals.length / 2, 10);
  eocd.writeUInt32LE(cd.length, 12); eocd.writeUInt32LE(offset, 16);
  return new Uint8Array(Buffer.concat([...locals, cd, eocd]));
}
const files = {
  'xl/workbook.xml': '<workbook xmlns:r="x"><sheets><sheet name="菜品" sheetId="1" r:id="rId1"/><sheet name="备注" sheetId="2" r:id="rId2"/></sheets></workbook>',
  'xl/_rels/workbook.xml.rels': '<Relationships><Relationship Id="rId2" Target="worksheets/sheet2.xml"/><Relationship Id="rId1" Target="worksheets/sheet1.xml"/></Relationships>',
  'xl/sharedStrings.xml': '<sst><si><t>菜名</t></si><si><t>分类</t></si><si><t>价格</t></si><si><r><t>蒜蓉粉丝</t></r><r><t>蒸扇贝</t></r></si><si><t>热菜 &amp; 招牌</t></si></sst>',
  'xl/worksheets/sheet1.xml': '<worksheet><sheetData><row r="1"><c r="A1" t="s"><v>0</v></c><c r="B1" t="s"><v>1</v></c><c r="C1" t="s"><v>2</v></c><c r="D1" t="inlineStr"><is><t>上架</t></is></c></row><row r="2"><c r="A2" t="s"><v>3</v></c><c r="B2" t="s"><v>4</v></c><c r="C2"><v>58</v></c><c r="D2" t="b"><v>1</v></c></row><row r="3"><c r="A3" t="inlineStr"><is><t>口水鸡</t></is></c><c r="C3"><v>36</v></c></row><row r="4"/></sheetData></worksheet>',
  'xl/worksheets/sheet2.xml': '<worksheet><sheetData/></worksheet>',
};
test('a hand-built xlsx reads back as header + rows, shared and inline strings alike, first sheet only', async () => {
  const table = await parseXlsxLite(zip(files));
  assert.deepEqual(table.header, ['菜名', '分类', '价格', '上架']);
  assert.deepEqual(table.rows, [['蒜蓉粉丝蒸扇贝', '热菜 & 招牌', '58', 'TRUE'], ['口水鸡', '', '36', '']]);
  assert.match(table.warnings[0], /2 worksheets; imported the first: 菜品/u);
});
test('not a zip, or a zip without a workbook, is refused with a plain message', async () => {
  await assert.rejects(parseXlsxLite(new Uint8Array([1, 2, 3])), /not a zip/u);
  await assert.rejects(parseXlsxLite(zip({ 'hello.txt': 'x' })), /not an \.xlsx/u);
});
