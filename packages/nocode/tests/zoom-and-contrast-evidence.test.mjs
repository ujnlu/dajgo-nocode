// 两份连着的验收把同一项写成 **Not verified**：
//
//   「Contrast Not verified：未用对比度测量器取得精确比值；200% Zoom Not verified」
//   「主要文字、对比度、焦点和移动回流基本合格，……200% 原生缩放也未完全验证」
//
// 两条各有各的成因，而都不是「产品不合格」：
//   - 对比度这个流程**一直在量**（`visual-probe.mjs` 的 `contrastRatio`，按 WCAG AA 判），
//     只是合格时一个数都不往外交，所以评审没法确认，只能记「没验证」。
//   - 200% 缩放**从来没量过**。它和窄视口不是一回事：回流测的是 320/390/768 的宽度，而缩放
//     把文字和布局一起放大，固定像素的容器会在 1440px 上原地被撑破。
import assert from 'node:assert/strict';
import test from 'node:test';
import { accessibilitySummary } from '../scripts/visual-judge.mjs';
import { scoreApp } from '../scripts/lib/visual-score.mjs';

const observation = extra => ({
  viewport: { width: 1440, height: 900 },
  document: { scrollWidth: 1440, clientWidth: 1440, scrollHeight: 2000, clientHeight: 900 },
  surface: {},
  ink: { cols: 32, rows: 48, cells: 1536, inked: 900, rowProfile: [], surfaceCols: 32, surfaceInk: 900, surfaceRowProfile: [] },
  typography: [{ px: 24, count: 1 }, { px: 16, count: 9 }, { px: 14, count: 20 }],
  contrast: [], clipped: [], overflowing: [], controls: [],
  records: { count: 6, fieldNodes: 20 }, pageErrors: [],
  ...extra,
});
const view = (viewId, extra) => ({ viewId, viewport: 'desktop', route: `/${viewId}`, viewType: 'List', observation: observation(extra) });
const zoomFindings = entry => scoreApp([entry]).findings.filter(f => f.dimension === 'zoom');

test('缩放**引入**的横向滚动要报,而本来就溢出的不重复报', () => {
  assert.equal(
    zoomFindings(view('a', { zoom200: { scrollWidth: 1900, clientWidth: 1440, overflow: true, overflowedAt100: false } })).length,
    1, '200% 下才出现的横向滚动是 WCAG 1.4.4 的那条,必须报');
  assert.equal(
    zoomFindings(view('b', { zoom200: { scrollWidth: 1900, clientWidth: 1440, overflow: true, overflowedAt100: true } })).length,
    0, '100% 就在溢出的页面已经由 `overflowing` 报过,在这里再扣一次是同一个缺陷收两次钱');
  assert.equal(
    zoomFindings(view('c', { zoom200: { scrollWidth: 1440, clientWidth: 1440, overflow: false, overflowedAt100: false } })).length,
    0);
});

test('量不到不等于通过 —— 这正是两份验收写 Not verified 的那个区别', () => {
  assert.equal(zoomFindings(view('d', { zoom200: null })).length, 0, '量不到时不该凭空报一条缺陷');
  // 但摘要里必须说出「没量到」,而不是让它读起来像通过。
  assert.equal(accessibilitySummary([view('d', { zoom200: null })]).zoom200.passed, null);
  assert.equal(
    accessibilitySummary([view('c', { zoom200: { scrollWidth: 1440, clientWidth: 1440, overflow: false, overflowedAt100: false } })]).zoom200.passed,
    true, '量了且没问题,才说得上通过');
});

test('合格时也要把对比度的数交出去 —— 评审要的是比值,不是一句「没发现问题」', () => {
  const runs = [
    { ratio: 13.99, fontPx: 24, large: true, element: 'h1' },
    { ratio: 5.19, fontPx: 14, large: false, element: 'button' },
    { ratio: 4.61, fontPx: 14, large: false, element: 'td' },
  ];
  const summary = accessibilitySummary([view('e', { contrast: runs })]);
  assert.equal(summary.contrast.textRunsMeasured, 3);
  assert.equal(summary.contrast.worstRatio, 4.61, '最差的那一条才是评审要看的数');
  assert.match(summary.contrast.worstAt, /14px/u);
  assert.equal(summary.contrast.belowAA, 0, '三条都过 AA');

  // 而不合格时,数和条数都要对得上。
  const failing = accessibilitySummary([view('f', { contrast: [...runs, { ratio: 2.1, fontPx: 13, large: false, element: 'span' }] })]);
  assert.equal(failing.contrast.belowAA, 1);
  assert.equal(failing.contrast.worstRatio, 2.1);
});

test('一段文字都没量到时,报的是「没量到」,不是 0 条问题', () => {
  const summary = accessibilitySummary([view('g', {})]);
  assert.equal(summary.contrast.textRunsMeasured, 0);
  assert.equal(summary.contrast.worstRatio, null, 'null 是「没有数」,0 会被读成「对比度是 0」');
});
