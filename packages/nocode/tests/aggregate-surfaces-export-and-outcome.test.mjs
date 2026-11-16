// 三个聚合面都有 CSV / Excel 导出入口,导入导出的回执都走 `command-outcome.ts`。
//
// 列表页早有三件套,首页、图表页一个导出按钮都没有,期间报表只有 PDF;导出成功从不播报,
// 导出失败在列表页是本地 `role="alert"`,导入回执是一个没有 role 的 `div`。同一件事
// (「我的操作有没有成功」)在四个面上四种答法,而「点了没反应」正是静默 200 那一族的形状。
// 这里钉住两件事:入口在(带 `smoke.mjs` 认的那组 `data-*`),出口只有一个。
import assert from 'node:assert/strict';
import test from 'node:test';
import { readFile } from 'node:fs/promises';
import path from 'node:path';
import { fileURLToPath } from 'node:url';

const ROOT = path.dirname(path.dirname(fileURLToPath(import.meta.url)));
const read = async file => stripComments(await readFile(path.join(ROOT, 'template-fragment/structures', file), 'utf8'));
// 先剥注释:这个仓库的注释里满是「从前是 role="alert"」这样的原话,不剥就会把说明当成代码。
function stripComments(source) {
  return source.replace(/\{\/\*[\s\S]*?\*\/\}/gu, '').replace(/\/\*[\s\S]*?\*\//gu, '').replace(/^\s*\/\/[^\n]*$/gmu, '');
}

const AGGREGATE_SURFACES = ['dashboard-view.tsx', 'chart-view.tsx', 'period-report-view.tsx'];
const LANGS = ['en', 'zh', "'zh-TW'", 'ja', 'ko', 'es', 'pt', 'it', 'tr', 'de', 'fr', 'ar'];

test('the shared export control carries the same markers the list export does', async () => {
  const control = await read('tabular-export.tsx');
  const list = await read('entity-list-view.tsx');
  for (const capability of ['export.csv', 'export.xlsx']) {
    assert.match(list, new RegExp(`data-export-capability="${capability.replace('.', '\\.')}"`, 'u'), `列表页的 ${capability} 按钮是参照物`);
    const at = control.indexOf(`data-export-capability="${capability}"`);
    assert.ok(at > 0, `tabular-export.tsx 缺 ${capability} 按钮`);
    const button = control.slice(control.lastIndexOf('<button', at), control.indexOf('</button>', at));
    assert.match(button, /data-business-utility="true"/u, `${capability}: smoke 与采集器按 data-business-utility 认导出`);
    assert.match(button, /type="button"/u);
    assert.doesNotMatch(button, /\bdisabled\b/u, `${capability}: 导出中用 aria-busy,不用 disabled —— 浏览器审计等不到可交互元素`);
  }
  assert.match(control, /aria-busy=\{exportingXlsx \|\| undefined\}/u);
  assert.match(control, /if \(count <= 0\) return null;/u, '空表的导出是一个只有表头的文件');
  assert.match(control, /from '\.\/csv-export'/u, 'CSV 与列表页同一条路');
  assert.match(control, /from '\.\/xlsx-export-engine'/u, 'Excel 与列表页同一条路(无能力时被换成桩,导入路径不变)');
  assert.match(control, /import \{ reportExport \} from '\.\/command-outcome';/u);
  assert.match(control, /void reportExport\(\(\) => \{/u, 'CSV 的成败也要说');
  assert.match(control, /await reportExport\(downloadXlsx\(/u);
});

test('every aggregate surface mounts the CSV / Excel export, keyed by its own surface name', async () => {
  const expectedSurface = { 'dashboard-view.tsx': 'dashboard', 'chart-view.tsx': 'chart', 'period-report-view.tsx': 'period-report' };
  for (const file of AGGREGATE_SURFACES) {
    const source = await read(file);
    assert.match(source, /import \{ TabularExport \} from '\.\/tabular-export';/u, `${file}: 没有导出入口`);
    assert.match(source, new RegExp(`<TabularExport[\\s\\S]{0,120}surface="${expectedSurface[file]}"`, 'u'), `${file}: surface 标记要能分清是哪个面在导出`);
  }
  const chart = await read('chart-view.tsx');
  assert.match(chart, /rows=\{\(\) => buckets\.map\(bucket => \[bucket\.label, bucket\.value\]\)\}/u, '图表导出的是桶,不是桶下面的记录');
  const report = await read('period-report-view.tsx');
  assert.match(report, /\[COPY\.total,\.\.\.report\.columns\.map\(col=>report\.totals\[col\.key\]\?\?0\)\]/u, '期间报表带合计行');
  const dashboard = await read('dashboard-view.tsx');
  assert.match(dashboard, /function DashboardExport\(/u);
  assert.match(dashboard, /usePanelRecords\(entity, view\.query\)/u, '首页导出的是瓦片正在汇总的那批行(同一个 hook,同一份范围)');
  assert.match(dashboard, /isSecretField\(field\)\s*\? maskedSecret\(/u, '机密列在文件里也要遮');
  assert.match(dashboard, /<DashboardExport view=\{view\} entity=\{entities\[0\]\} \/>/u);
});

test('export and import outcomes leave through command-outcome, not a local alert', async () => {
  const outcome = await read('command-outcome.ts');
  assert.match(outcome, /export function reportExport\(/u);
  assert.match(outcome, /toast\.success\(COPY\.exported\(format, rows\)\)/u, '成功要说');
  assert.match(outcome, /cause => \{ reportFailure\(Promise\.reject\(cause\)\); \}/u, '失败走既有的 reportFailure');
  assert.match(outcome, /export function reportImported\(/u);
  assert.match(outcome, /toast\.success\(COPY\.imported\(written\)\)/u);
  assert.match(outcome, /reportFailure\(Promise\.reject\(new Error\(COPY\.importRefused\(receipt\.refused\.length\)\)\)\)/u);

  const list = await read('entity-list-view.tsx');
  assert.doesNotMatch(list, /xlsxError|exportXlsxFailed/u, '列表页不再有本地的 Excel 失败状态');
  assert.equal((list.match(/reportExport\(/gu) ?? []).length, 3, 'CSV / Excel / PDF 三种导出都走同一个出口');
  assert.ok(list.includes("'CSV', records.length") && list.includes("'Excel', records.length") && list.includes("'PDF', records.length"));
  assert.match(list, /import \{[^}]*\breportExport\b[^}]*\} from '\.\/command-outcome';/u);

  const report = await read('period-report-view.tsx');
  assert.match(report, /void reportExport\(downloadRecordPdf\(/u, '期间报表的 PDF 也走同一个出口');
  assert.doesNotMatch(report, /setError\(/u);

  const dialog = await read('record-import-dialog.tsx');
  assert.match(dialog, /import \{ reportImported \} from '\.\/command-outcome';/u);
  assert.match(dialog, /const receipt = reconcileImport\(\{[^}]*\}\);\s*setReceipt\(receipt\);\s*reportImported\(receipt\);/u, '回执一算出来就报');
  assert.match(dialog, /data-import-receipt="true" role="status"/u, '弹窗里的回执是一个 status 区域');
});

test('the new copy carries every language the product offers', async () => {
  const outcome = await read('command-outcome.ts');
  for (const key of ['exported', 'imported', 'importRefused', 'importNothingLanded']) {
    const at = outcome.indexOf(`  ${key}:`);
    assert.ok(at > 0, `command-outcome.ts 缺 COPY.${key}`);
    const entry = outcome.slice(at, outcome.indexOf('\n  }),', at) === -1 ? at + 1500 : outcome.indexOf('\n  }),', at) + 5);
    for (const lang of LANGS) assert.ok(entry.includes(`${lang}:`), `COPY.${key} 缺 ${lang}`);
  }
  const control = await read('tabular-export.tsx');
  for (const key of ['exportCsv', 'exportXlsx', 'exportingXlsx']) {
    const at = control.indexOf(`  ${key}:`);
    assert.ok(at > 0, `tabular-export.tsx 缺 COPY.${key}`);
    const entry = control.slice(at, control.indexOf('\n', at));
    for (const lang of LANGS) assert.ok(entry.includes(`${lang}:`), `COPY.${key} 缺 ${lang}`);
  }
});
