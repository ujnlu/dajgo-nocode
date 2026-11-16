// 导出一族的回执:点名了格式的 needs-ai capability 行,由 smoke 真下载的字节数作证。
import test from 'node:test';
import assert from 'node:assert/strict';
import {
  exportFormatsClaimed, exportProbePlan, runExportProbes, bankableExportProbes,
} from '../scripts/lib/receipt-prober.mjs';

const ledger = { requirements: [
  { id: 'r1', state: 'needs-ai', family: 'capability', text: '**导出文件**：PDF 和 Excel' },
  { id: 'r2', state: 'needs-ai', family: 'capability', text: '产品支持把相关数据导出为 PDF 和 Excel' },
  { id: 'r3', state: 'needs-ai', family: 'capability', text: '支持导出 CSV' },
  { id: 'r4', state: 'proved', family: 'capability', text: 'PDF 与 Excel 导出' },
  { id: 'r5', state: 'needs-ai', family: 'capability', text: '上传 Excel 报表并映射列' },
  { id: 'r6', state: 'needs-ai', family: 'completeness', text: '导出为 PDF' },
] };

test('只认导出动词加格式名;上传 Excel 不是导出', () => {
  assert.deepEqual(exportFormatsClaimed('导出为 PDF 和 Excel'), ['xlsx', 'pdf']);
  assert.deepEqual(exportFormatsClaimed('Export the ledger as XLSX'), ['xlsx']);
  assert.deepEqual(exportFormatsClaimed('exportação em PDF e Excel'), ['xlsx', 'pdf']);
  assert.deepEqual(exportFormatsClaimed('上传 Excel 报表并映射列'), []);
  assert.deepEqual(exportFormatsClaimed('生成报表'), []);
});

test('计划按格式组合分组,只收 needs-ai 的 capability 行', () => {
  const plan = exportProbePlan(ledger);
  assert.deepEqual(plan.map(e => [e.formats.join('+'), e.requirementIds]),
    [['xlsx+pdf', ['r1', 'r2']], ['csv', ['r3']]]);
});

test('每一种点名的格式都落盘才有回执;少一种就是 why', () => {
  const plan = exportProbePlan(ledger);
  const rows = runExportProbes(plan, { exports: { route: '/membros', downloads: { xlsx: { bytes: 17237 }, pdf: { bytes: 0 } } } });
  assert.deepEqual(rows.map(r => r.receipts), [[], []]);
  assert.match(rows[0].why, /pdf/);
  const ok = runExportProbes(plan, { exports: { route: '/membros', downloads: { xlsx: { bytes: 17237 }, pdf: { bytes: 14261 }, csv: { bytes: 362 } } } });
  assert.deepEqual(ok.map(r => r.receipts), [['projected'], ['projected']]);
  assert.deepEqual(bankableExportProbes(ok).map(b => b.requirementId), ['r1', 'r2', 'r3']);
  // 没观察到任何页面 —— 一条都不入账。
  assert.deepEqual(bankableExportProbes(runExportProbes(plan, {})), []);
});
