import assert from 'node:assert/strict';
import { createRequire } from 'node:module';
import { readFile } from 'node:fs/promises';
import { runInNewContext } from 'node:vm';
const require = createRequire(import.meta.url);
const xlsx = require(process.env.XLSX_TEST_MODULE || 'xlsx');
assert.equal(xlsx.version, '0.20.3');
const { buildXlsx, downloadXlsx, xlsxNumericValue } = await import('../template-fragment/structures/xlsx-export.ts');
const decode = async (header, rows) => {
  const bytes = buildXlsx(header, rows); // Main's dependency-free OOXML writer; SheetJS is read-only here.
  assert.equal(bytes[0], 0x50);
  assert.equal(bytes[1], 0x4b);
  const book = xlsx.read(bytes, { type: 'array' });
  return book.Sheets[book.SheetNames[0]];
};
const sheet = await decode(['Müşteri', 'Satış', 'Kâr', 'Not'], [
  ['Çağrı Şirketi', 1250.5, 250.25, '=1+1'],
  ['İpek Öztürk', 80, -20.75, '+SUM(A1:A2)'],
]);
assert.deepEqual(xlsx.utils.sheet_to_json(sheet, { header: 1 }), [
  ['Müşteri', 'Satış', 'Kâr', 'Not'],
  ['Çağrı Şirketi', 1250.5, 250.25, '=1+1'],
  ['İpek Öztürk', 80, -20.75, '+SUM(A1:A2)'],
]);
assert.equal(sheet.C2.v + sheet.C3.v, 229.5);
assert.equal(sheet.C3.t, 'n');
for (const key of ['D2', 'D3']) { assert.equal(sheet[key].t, 's'); assert.equal(sheet[key].f, undefined); }
const other = await decode(['Specimen', 'Temperature', 'Marker'], [
  ['雪豹', -4.5, '@tag'], ['Moss', 0, '-2+4'], ['Fern', 10, '\t=NOW()'],
]);
assert.deepEqual(xlsx.utils.sheet_to_json(other, { header: 1 }), [
  ['Specimen', 'Temperature', 'Marker'], ['雪豹', -4.5, '@tag'], ['Moss', 0, '-2+4'], ['Fern', 10, '\t=NOW()'],
]);
assert.deepEqual(xlsx.utils.sheet_to_json(await decode(['Name', 'Value'], []), { header: 1 }), [['Name', 'Value']]);
const listSource = await readFile(new URL('../template-fragment/structures/entity-list-view.tsx', import.meta.url), 'utf8');
const handler = listSource.slice(listSource.indexOf('const exportXlsx = '), listSource.indexOf('const exportPdf = '));
let generated, exportError;
const context = {
  view: { title: 'Numeric Values' }, stateGroups: null,
  records: [{ amount: '1,234.5' }, { amount: '- 20.75' }, { amount: '0' }, { amount: null }, { amount: '' }, { amount: '  ' }],
  columnFields: [{ name: 'amount', label: 'Amount', type: 'currency' }],
  setExportingXlsx() {},
  reportExport: work => Promise.resolve(work).then(() => { exportError = ''; }, () => { exportError = 'failed'; }),
  isSecretField: () => false, isNumericField: () => true, xlsxNumericValue,
  async downloadXlsx(_title, header, rows) { generated = await decode(header, rows); },
};
const exportHandler = runInNewContext(`${handler}; exportXlsx`, context);
await exportHandler();
assert.equal(exportError, '');
assert.equal(generated.A2.t, 'n');
assert.equal(generated.A2.v, 1234.5);
assert.equal(generated.A3.t, 'n');
assert.equal(generated.A3.v, -20.75);
assert.equal(generated.A4.v, 0);
for (const key of ['A5', 'A6', 'A7']) assert.equal(generated[key]?.v ?? '', '');
for (const invalid of ['12oops', '1.2.3', ',', Infinity, true]) {
  generated = undefined;
  context.records = [{ amount: invalid }];
  await exportHandler();
  assert.equal(exportError, 'failed');
  assert.equal(generated, undefined);
}
assert.throws(() => buildXlsx(['Value'], [[{ f: 'NOW()' }]]), /scalar/i);
assert.throws(() => buildXlsx(['Value'], [[Infinity]]), /finite/i);
let clicked = 0, revoked = 0, removed = 0;
const oldDocument = globalThis.document, oldCreate = URL.createObjectURL, oldRevoke = URL.revokeObjectURL;
try {
  URL.createObjectURL = blob => { assert.equal(blob.type, 'application/vnd.openxmlformats-officedocument.spreadsheetml.sheet'); return 'blob:test'; };
  URL.revokeObjectURL = () => { revoked += 1; };
  globalThis.document = { body: { append() {} }, createElement: () => ({ style: {}, click() { clicked += 1; throw new Error('download refused'); }, remove() { removed += 1; } }) };
  assert.throws(() => downloadXlsx('Report', ['Value'], [[1]]), /download refused/);
  await new Promise(resolve => setTimeout(resolve, 10));
  assert.deepEqual([clicked, revoked, removed], [1, 1, 1]);
} finally { globalThis.document = oldDocument; URL.createObjectURL = oldCreate; URL.revokeObjectURL = oldRevoke; }
console.log('PASS: real XLSX Unicode, numeric profits, unrelated model, literal text, empty scope, invalid cells, failure cleanup');
