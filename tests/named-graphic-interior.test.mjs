import assert from 'node:assert/strict';
import { readFile } from 'node:fs/promises';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import test from 'node:test';

import { INTERACTIVE_CONTROL_SELECTOR } from '../packages/shared/scripts/browser-qa-collector.mjs';

// A named chart's interior is not a pile of unnamed controls.
//
// recharts puts `tabindex="0"` on the `<g class="recharts-layer">` it draws, and the
// collector's own control selector carries `[tabindex]:not([tabindex="-1"])` — so the
// group came back as an interactive control with no accessible name of its own. Measured
// on a generated coffee-brand app at 1440px, `/ops-overview`: 68 controls, two of them
// `g.recharts-pie`, both inside a `role="img"` carrying
// 「订单 · 状态分布：待付款 2，…，已退款 1，峰值 待付款 2」 — the whole chart is named and
// the product is doing the right thing. The finding reproduced in all three runs of the
// renderer baseline gate, which is what a stable false positive looks like.
//
// Same shape as `accessible-label.test.mjs` beside it: the renderer followed ARIA and the
// collector did not. `role="img"` makes its subtree opaque to assistive technology, so
// what is inside it was never meant to be surfaced as a control.

const COLLECTOR = path.join(
  path.dirname(fileURLToPath(import.meta.url)),
  '../packages/shared/scripts/browser-qa-collector.mjs',
);

const NATIVE_CONTROL = 'button, a[href], input, select, textarea, [role="button"], [role="link"]';
const source = await readFile(COLLECTOR, 'utf8');

// Mirrors the in-page helper, which cannot be imported: it is serialized into the browser
// context. Kept in step by the source assertions at the bottom.
function insideNamedGraphic(element) {
  const graphic = element.closest('[role="img"]');
  if (!graphic) return false;
  if (!(graphic.getAttribute('aria-label') ?? '').trim()) return false;
  return !element.matches(NATIVE_CONTROL);
}

// The three DOM methods the helper touches, and nothing else.
function node({ tag, graphic = null, native = false }) {
  return {
    tag,
    closest: selector => (selector === '[role="img"]' ? graphic : null),
    matches: selector => (selector === NATIVE_CONTROL ? native : false),
  };
}
const namedChart = { getAttribute: () => '订单 · 状态分布：待付款 2，已退款 1' };
const namelessChart = { getAttribute: () => '  ' };

test('a recharts group inside a named chart is exempt', () => {
  assert.equal(insideNamedGraphic(node({ tag: 'g', graphic: namedChart })), true);
});

test('a chart with no name of its own is still a finding', () => {
  // 这条是豁免的边界:整张图没有名字才是真问题,豁免不能把它一起吃掉。
  assert.equal(insideNamedGraphic(node({ tag: 'g', graphic: namelessChart })), false);
});

test('a real control inside a named chart is not exempt', () => {
  // `role="img"` 里真放了个按钮,那是另一回事——ARIA 上就不该那么写,而且它确实点得动。
  assert.equal(insideNamedGraphic(node({ tag: 'button', graphic: namedChart, native: true })), false);
});

test('an unnamed control outside any chart is untouched', () => {
  assert.equal(insideNamedGraphic(node({ tag: 'div' })), false);
});

test('the selector that creates the false positive is still there', () => {
  // 豁免存在的理由是这条选择器。哪天它不再收 tabindex,这个豁免就该重新论证而不是留着。
  assert.match(INTERACTIVE_CONTROL_SELECTOR, /\[tabindex\]:not\(\[tabindex="-1"\]\)/u);
});

test('the collector applies the exemption where the finding is built', () => {
  assert.match(source, /insideNamedGraphic/u, 'the helper is gone from the collector');
  assert.match(source, /!accessibleText\(element\) && !insideNamedGraphic\(element\)/u,
    'unnamedInteractiveControls no longer filters through the exemption');
  // 两个条件都要在源码里,否则镜像和实现会悄悄分家。
  assert.match(source, /aria-label'\) \?\? ''\)\.trim\(\)/u, 'the named-chart condition is gone');
  assert.match(source, /!element\.matches\(NATIVE_CONTROL\)/u, 'the native-control condition is gone');
});
