import test from 'node:test';
import assert from 'node:assert/strict';
import { readFile } from 'node:fs/promises';
import { runInNewContext } from 'node:vm';
import * as spreadsheet from '../template-fragment/structures/xlsx-export.ts';
import { filterRecordSet } from '../template-fragment/structures/record-filtering.ts';
import { capabilityPlan } from '../scripts/lib/capability-plan.mjs';

test('Excel export selects only the export capability, independently from import', () => {
  for (const request of ['导出 Excel 报表', 'Export XLSX reports']) {
    const plan = capabilityPlan({ request });
    assert.deepEqual(plan.capabilities, ['export.xlsx']);
    assert.deepEqual(plan.packages, ['xlsx@https://cdn.sheetjs.com/xlsx-0.20.3/xlsx-0.20.3.tgz']);
  }
  assert.deepEqual(capabilityPlan({ request: '客户列表 CSV 导出' }).packages, []);
  assert.ok(capabilityPlan({ request: 'Import XLSX rows' }).capabilities.includes('import.xlsx'));
});

test('numeric values follow repository semantics without converting bad values to zero', () => {
  for (const [value, expected] of [['1,234.5', 1234.5], ['- 20.75', -20.75], ['0', 0], [0, 0], [-7.5, -7.5], [null, ''], ['', ''], ['  ', '']]) {
    assert.equal(spreadsheet.xlsxNumericValue(value), expected);
  }
  for (const value of ['12oops', '1.2.3', ',', Infinity, true, {}, []]) {
    assert.throws(() => spreadsheet.xlsxNumericValue(value), /number|finite/i);
  }
});

test('workbook rejects objects and non-finite values instead of writing misleading text', () => {
  for (const value of [{ f: 'NOW()' }, Infinity, NaN, []]) {
    assert.throws(() => spreadsheet.buildXlsx(['Value'], [[value]]), /scalar|finite/i);
  }
});

test('XLSX action handles pending/failed loads and tracks generation state', async () => {
  const source = await readFile(new URL('../template-fragment/structures/entity-list-view.tsx', import.meta.url), 'utf8');
  assert.match(source, /await reportExport\(downloadXlsx\(/u, '成败走 command-outcome 的 reportExport');
  assert.match(source, /finally\s*\{\s*setExportingXlsx\(false\)/u);
  assert.match(source, /aria-busy=\{exportingXlsx \|\| undefined\}/u);
  // Not `disabled`: a disabled control is one the browser audit waits on until it times out.
  // The second press is refused inside the handler instead.
  assert.doesNotMatch(source, /disabled=\{exportingXlsx/u);
  assert.match(source, /const exportXlsx = async \(\) => \{\s*if \(exportingXlsx \|\| isPending \|\| failed\) return;/u);
});

test('actual list handler uses final filtered grouped rows and readable projection; failure clears busy', async () => {
  const source = await readFile(new URL('../template-fragment/structures/entity-list-view.tsx', import.meta.url), 'utf8');
  const handler = source.slice(source.indexOf('const exportXlsx = '), source.indexOf('const exportPdf = '));
  assert.doesNotMatch(handler, /useRecords|useDeclaredQuery|fetch\(/);
  const authorized = [
    { id: 'a', day: '2026-09-01', customer: 'c1', profit: '17.5', ref: 'SIR-0001', secret: 'hidden', invisible: 'never export' },
    { id: 'b', day: '2026-09-03', customer: 'c2', profit: '-2', ref: 'SIR-0002', secret: 'hidden' },
    { id: 'c', day: '2026-08-31', customer: 'c3', profit: 9000, ref: 'SIR-0003', secret: 'hidden' },
  ];
  const records = filterRecordSet(authorized, { day: { from: '2026-09-01', to: '2026-09-03' } });
  let failDownload;
  const states = [], errors = [], calls = [];
  const context = {
    records, stateGroups: [{ records: [records[1], records[0]] }], view: { title: 'Özet' },
    // 处理函数开头的重入闸读这三个状态；按钮不再 disabled。
    exportingXlsx: false, isPending: false, failed: false,
    // `ref` 是一列编号(`autonumber`):`isNumericField` 认它(右对齐用),而它的值是
    // `SIR-0001` —— 走数字那条路会抛,而那一次抛会把整份导出变成一句「无法导出」。
    columnFields: [{ name: 'customer', label: 'Müşteri', type: 'relation' }, { name: 'profit', label: 'Kâr', type: 'currency' }, { name: 'ref', label: 'No', type: 'autonumber' }, { name: 'secret', type: 'secret' }],
    setExportingXlsx: value => states.push(value),
    // 成败都走 `command-outcome.ts` 的 `reportExport`:失败进 `reportFailure`,不再有本地 error 状态。
    reportExport: work => Promise.resolve(work).then(() => {}, error => { errors.push(error.message); }),
    exportHeaders: ['Müşteri', 'Kâr', 'No', 'secret'],
    exportRows: () => records.map(record => [record.customer, record.profit, record.ref, '••••']),
    reportFailure: promise => { void promise.catch(error => errors.push(error.message)); },
    isSecretField: field => field.type === 'secret', maskedSecret: () => '••••',
    isNumericField: type => type === 'currency' || type === 'autonumber',
    xlsxNumericCell: (value, fallback) => spreadsheet.xlsxNumericCell(value, fallback),
    resolveRelation: (_field, value) => ({ c1: 'Çağrı', c2: '=Literal Name' }[value] ?? value),
    formatFieldValue: value => String(value),
    downloadXlsx: (...args) => { calls.push(args); return new Promise((_resolve, reject) => { failDownload = reject; }); },
  };
  const run = runInNewContext(`${handler}; exportXlsx`, context);
  const pending = run();
  assert.deepEqual(states, [true]);
  assert.deepEqual(JSON.parse(JSON.stringify(calls[0].slice(1))), [['Müşteri', 'Kâr', 'No', 'secret'],
    [['=Literal Name', -2, 'SIR-0002', '••••'], ['Çağrı', 17.5, 'SIR-0001', '••••']]]);
  assert.equal(calls[0][2].reduce((sum, row) => sum + row[1], 0), 15.5);
  // 编号列以文本落格,而不是把整份导出带走。
  assert.deepEqual(calls[0][2].map(row => typeof row[2]), ['string', 'string']);
  failDownload(new Error('generation failed'));
  await pending;
  assert.deepEqual(states, [true, false]);
  assert.deepEqual(errors, ['generation failed']);
});

test('a failed browser click releases the object URL and removes the temporary anchor', async () => {
  const oldDocument = globalThis.document, create = URL.createObjectURL, revoke = URL.revokeObjectURL;
  let removed = 0, revoked = 0;
  try {
    URL.createObjectURL = () => 'blob:test-cleanup';
    URL.revokeObjectURL = () => { revoked += 1; };
    globalThis.document = { body: { append() {} }, createElement: () => ({ style: {}, click() { throw new Error('download refused'); }, remove() { removed += 1; } }) };
    assert.throws(() => spreadsheet.downloadXlsx('Report', ['Value'], [[1]]), /download refused/);
    await new Promise(resolve => setTimeout(resolve, 20));
    assert.deepEqual([removed, revoked], [1, 1]);
  } finally { globalThis.document = oldDocument; URL.createObjectURL = create; URL.revokeObjectURL = revoke; }
});
