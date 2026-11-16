import assert from 'node:assert/strict';
import { createRequire } from 'node:module';
import { spawnSync } from 'node:child_process';
import { buildXlsxWithSheetJs } from '../template-fragment/structures/xlsx-export-engine.ts';
const require = createRequire(import.meta.url);
const xlsx = require(process.env.XLSX_TEST_MODULE || 'xlsx');
assert.equal(xlsx.version, '0.20.3');
const header = ['Müşteri', 'Kâr', 'Not'];
const rows = [['Çağrı Şirketi', 250.25, '=1+1'], ['雪豹', -20.75, '+SUM(A1:A2)'], ['00123987', 0, '@tag']];
const bytes = await buildXlsxWithSheetJs(header, rows, { xlsx });
assert.deepEqual([...bytes.slice(0, 2)], [0x50, 0x4b]);
const book = xlsx.read(bytes, { type: 'array' });
const sheet = book.Sheets[book.SheetNames[0]];
assert.deepEqual(xlsx.utils.sheet_to_json(sheet, { header: 1 }), [header, ...rows]);
assert.equal(sheet.B2.v + sheet.B3.v + sheet.B4.v, 229.5);
for (const key of ['C2', 'C3', 'C4']) { assert.equal(sheet[key].t, 's'); assert.equal(sheet[key].f, undefined); }
assert.equal(sheet.A4.t, 's');
const valid = '中文 Türkçe İıŞş 😀 <&>"\'\t\n\rfin';
for (const invalid of ['\ufffe', '\uffff', '\u0001', '\ud800', '\udfff']) {
  const bytes = await buildXlsxWithSheetJs([valid + invalid], [[valid + invalid]], { xlsx });
  const parsed = spawnSync(process.env.PYTHON ?? 'python3', ['-c', `
import io, sys, zipfile, xml.etree.ElementTree as ET
with zipfile.ZipFile(io.BytesIO(sys.stdin.buffer.read())) as workbook:
    for name in workbook.namelist():
        if name.endswith('.xml') or name.endswith('.rels'): ET.fromstring(workbook.read(name))
`], { input: bytes, encoding: 'utf8' });
  assert.equal(parsed.status, 0, parsed.stderr);
  const book = xlsx.read(bytes, { type: 'array' });
  assert.deepEqual(xlsx.utils.sheet_to_json(book.Sheets.Export, { header: 1 }), [[valid], [valid]]);
}
for (const value of [{ f: 'NOW()' }, Infinity, NaN, []]) {
  await assert.rejects(buildXlsxWithSheetJs(['Value'], [[value]], { xlsx }), /scalar|finite/i);
}
await assert.rejects(buildXlsxWithSheetJs(['Value'], [Array(16385).fill(0)], { xlsx }), /limit/i);
console.log('PASS: actual SheetJS writer, numeric/text values, Unicode, independent ZIP/XML parse, invalid cell refusal');
