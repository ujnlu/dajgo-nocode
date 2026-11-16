// 判据对页面形态的两处误读，实测一份家庭开支追踪：`systemResource: "report"` 的期间报表页
// （十二行月度合计的窄表）在平板上吃了一个 `fill` blocker，三张 EntityForm 页在两种手机宽度
// 各吃一个 `hierarchy` minor —— 报表本来就稀，表单本来就只有标题和标签两级。
import assert from 'node:assert/strict';
import test from 'node:test';
import { scoreView } from '../scripts/lib/visual-score.mjs';

const sparse = () => ({
  ink: { surfaceRowProfile: [1, 1, 0, 0, 0, 0, 0, 0, 0, 0, 0, 0], surfaceCols: 1, surfaceInk: 2 },
  typography: [{ px: 14, chars: 400 }, { px: 22, chars: 12 }],
  records: { count: 0, fieldMarkers: 0 },
  surface: { height: 900 },
  viewport: { width: 768, height: 1024 },
  document: { scrollWidth: 768, clientWidth: 768 },
});
const dimensions = result => (result.findings ?? []).map(finding => finding.dimension);

test('a period report is not charged for the sparse table it is', () => {
  const list = scoreView(sparse(), { viewId: 'x', viewport: 'tablet', appContext: { viewType: 'EntityList' } });
  assert.ok(dimensions(list).includes('fill'), JSON.stringify(list.findings));
  const report = scoreView(sparse(), { viewId: 'x', viewport: 'tablet', appContext: { viewType: 'EntityList', systemResource: 'report' } });
  assert.ok(!dimensions(report).includes('fill') && !dimensions(report).includes('whitespace'), JSON.stringify(report.findings));
});

test('a form page reads with two type sizes; a list still owes three', () => {
  const list = scoreView(sparse(), { viewId: 'x', viewport: 'mobile', appContext: { viewType: 'EntityList' } });
  assert.ok(dimensions(list).includes('hierarchy'), JSON.stringify(list.findings));
  const form = scoreView(sparse(), { viewId: 'x', viewport: 'mobile', appContext: { viewType: 'EntityForm' } });
  assert.ok(!dimensions(form).includes('hierarchy'), JSON.stringify(form.findings));
});
