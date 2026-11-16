// The delivered pages, measured the way the comp was measured.
//
// The two fixtures below are the two screenshots of one delivered restaurant console:
// the View the comp drew (stat row, dish photography, a live-order rail) and a View that
// got the palette and nothing else (a two-column grid of four-line cards). Every gate
// passed on that product, `houseStyleDisagreements` included -- the pages agree with each
// other perfectly, because they are uniformly plain below the header.

import assert from 'node:assert/strict';
import { existsSync } from 'node:fs';
import { mkdir, mkdtemp, writeFile } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import path from 'node:path';
import test from 'node:test';
import { fileURLToPath } from 'node:url';

import {
  densityShortfalls,
  loadContractExpectations,
  primaryViewFillShortfall,
  renderedDensity,
} from '../../shared/scripts/browser-qa-collector.mjs';

const here = path.dirname(fileURLToPath(import.meta.url));

async function chromiumOrNull() {
  const modulePath = path.join(here, '../../shared/node_modules/playwright-core');
  if (!existsSync(modulePath)) return null;
  const loaded = await import(`${modulePath}/index.js`);
  const chromium = loaded.chromium ?? loaded.default?.chromium;
  if (!chromium || !existsSync(chromium.executablePath())) return null;
  return chromium;
}

const SHELL = `<style>
  body { margin: 0; font: 14px/1.5 system-ui; background: #faf6ef; }
  #surface { width: 1280px; min-height: 720px; padding: 32px; box-sizing: border-box; }
  .card { border: 1px solid #e6ded0; border-radius: 10px; background: #fff; padding: 16px; }
</style>`;

// The catalogue: a stat row, then rows carrying an image, a title, a blurb, four meta
// fields, a price and two commands, with a live-order rail beside them.
const DENSE = `${SHELL}<div id="surface" style="display:grid;grid-template-columns:1fr 300px;gap:24px">
  <div>
    <h1 style="font:600 40px serif;margin:0 0 8px">今日菜单</h1>
    <p style="margin:0 0 20px">从顾客浏览到后厨出餐，菜品供应状态与实时订单保持同步。</p>
    <div style="display:flex;gap:40px;margin-bottom:20px">
      ${[['4', '时令上新'], ['5', '今日供应'], ['11 分钟', '平均出餐']]
        .map(([n, l]) => `<div><div style="font:600 28px serif">${n}</div><div>${l}</div></div>`).join('')}
    </div>
    ${Array.from({ length: 5 }, (unused, index) => `
      <div class="card" data-record-id="d${index}" style="display:flex;gap:16px;margin-bottom:14px">
        <svg width="190" height="120"><rect width="190" height="120" fill="#d8cdb8"/></svg>
        <div style="flex:1">
          <div style="font:600 20px serif">炭烤香草鸡腿 ${index}</div>
          <div>鸡腿低温腌制后炭烤，搭配时令烤蔬菜与香草汁。</div>
          <div style="margin-top:8px">主菜 · 评分 4.7 · 22 分钟 · 微辣</div>
        </div>
        <div style="text-align:right">
          <div style="font:600 26px serif">￥58</div>
          <span class="card" style="padding:4px 10px">可点</span>
          <span class="card" style="padding:4px 10px">编辑菜品</span>
        </div>
      </div>`).join('')}
  </div>
  <div class="card">
    <div style="font:600 22px serif;margin-bottom:12px">实时订单</div>
    ${Array.from({ length: 6 }, (unused, index) => `
      <div class="card" style="margin-bottom:10px">
        <div>#024${index} · A0${index} · 2位</div>
        <div>黑松露菌菇烩饭 ×1 · 柚香三文鱼沙拉 ×1</div>
      </div>`).join('')}
  </div>
</div>`;

// The shift plan: the same palette, the same serif, the same card — and four short lines
// per record in a two-column grid, on a field of nothing.
const SPARSE = `${SHELL}<div id="surface">
  <h1 style="font:600 40px serif;margin:0 0 8px">班次计划</h1>
  <p style="margin:0 0 28px">把菜品制作责任、备餐时段与供应状态排在同一张计划中。</p>
  <div style="display:grid;grid-template-columns:1fr 1fr;gap:24px">
    ${Array.from({ length: 5 }, (unused, index) => `
      <div class="card" data-record-id="s${index}" style="border-left:4px solid #d4703a;padding:20px">
        <div>午市 10:30-14:00</div>
        <div style="font:600 18px serif">炭烤香草鸡腿 ${index}</div>
        <div>主菜 · 22 分钟</div>
        <span class="card" style="padding:4px 10px">正常供应</span>
      </div>`).join('')}
  </div>
</div>`;

async function fillOf(page, html) {
  await page.setContent(html);
  return renderedDensity(page.locator('#surface'));
}

test('the View the comp drew and the View that got only its palette measure apart', async () => {
  const chromium = await chromiumOrNull();
  if (!chromium) return;
  const browser = await chromium.launch();
  try {
    const page = await browser.newPage({ viewport: { width: 1280, height: 720 } });
    const dense = await fillOf(page, DENSE);
    const sparse = await fillOf(page, SPARSE);
    assert.ok(dense.records >= 5, `records on the catalogue: ${dense.records}`);
    assert.ok(sparse.records >= 5, `records on the shift plan: ${sparse.records}`);
    // The number the check is anchored on. Both pages are the same product, the same
    // palette and the same card; only one of them carries anything. Measured: 43% and
    // 12%, a ratio of 0.28 against a threshold of 0.55.
    assert.ok(dense.fill > 0.4, `the catalogue should be full: ${dense.fill}`);
    assert.ok(sparse.fill < dense.fill * 0.55,
      `the shift plan should read as improvised: ${sparse.fill} vs ${dense.fill}`);
  } finally {
    await browser.close();
  }
});

test('the shortfall is reported against the richest View, not a median', () => {
  // Eleven plain Views and one designed one: a median-anchored check reports nothing on
  // exactly the product that has the problem, because the median is plain too.
  const byViewId = new Map([['menu-catalogue', { fill: 0.72, records: 5 }]]);
  for (let index = 0; index < 11; index += 1) {
    byViewId.set(`plain-${index}`, { fill: 0.22, records: 4 });
  }
  const [finding] = densityShortfalls(byViewId);
  assert.match(finding, /^11 View\(s\) carry less than 55% of what menu-catalogue carries/u);
  assert.match(finding, /menu-catalogue fills 72%/u);
  assert.match(finding, /\+5/u, 'the list is capped and says how many it dropped');
});

test('what the check declines to judge', () => {
  // A View with no records is a login form or a single-record detail; it is not held to
  // a catalogue's density.
  assert.deepEqual(densityShortfalls(new Map([
    ['catalogue', { fill: 0.72, records: 5 }],
    ['login', { fill: 0.06, records: 0 }],
    ['about', { fill: 0.08, records: 0 }],
  ])), []);
  // Fewer than three measured Views is not a product to compare across.
  assert.deepEqual(densityShortfalls(new Map([
    ['catalogue', { fill: 0.72, records: 5 }],
    ['plain', { fill: 0.10, records: 4 }],
  ])), []);
  // Uniformly plain has one problem and it is not this one: with no page demonstrating
  // the product could do better, this check has nothing to anchor on and says nothing.
  assert.deepEqual(densityShortfalls(new Map([
    ['a', { fill: 0.20, records: 4 }],
    ['b', { fill: 0.08, records: 4 }],
    ['c', { fill: 0.07, records: 4 }],
  ])), []);
  // A product whose pages all carry comparably is left alone.
  assert.deepEqual(densityShortfalls(new Map([
    ['a', { fill: 0.70, records: 5 }],
    ['b', { fill: 0.62, records: 5 }],
    ['c', { fill: 0.55, records: 5 }],
  ])), []);
});

test('density compares only like desktop surfaces with the same contract shape', () => {
  // The run that exposed this had one analysis View with a chart plus a table, and five
  // ordinary lists with different row/column counts. Raw occupied pixels made the
  // chart a 69% target and called a complete three-row supplier table (11%) improvised.
  // Neither difference is a missing design: one is a different surface kind and the
  // other is the amount of data the contract asked that table to show.
  assert.deepEqual(densityShortfalls(new Map([
    ['analysis', { fill: 0.69, records: 5, comparisonGroup: 'ChartView|5-records|5-fields' }],
    ['suppliers', { fill: 0.11, records: 3, comparisonGroup: 'EntityList|3-records|3-fields' }],
    ['invoices', { fill: 0.21, records: 3, comparisonGroup: 'EntityList|3-records|6-fields' }],
    ['bills', { fill: 0.30, records: 5, comparisonGroup: 'EntityList|5-records|5-fields' }],
    ['adjustments', { fill: 0.17, records: 3, comparisonGroup: 'EntityList|3-records|6-fields' }],
  ])), []);

  // Same kind, same amount of projected data, materially less content: still red.
  const [finding] = densityShortfalls(new Map([
    ['designed', { fill: 0.72, records: 4, comparisonGroup: 'EntityList|4-records|5-fields' }],
    ['plain-a', { fill: 0.22, records: 4, comparisonGroup: 'EntityList|4-records|5-fields' }],
    ['plain-b', { fill: 0.20, records: 4, comparisonGroup: 'EntityList|4-records|5-fields' }],
  ]));
  assert.match(finding, /^2 View\(s\) carry less than 55%/u);

  // The exact same glyph measurements are not a mobile composition verdict: stacking,
  // wrapping and horizontal scrolling make the page-height denominator non-linear.
  assert.deepEqual(densityShortfalls(new Map([
    ['designed', { fill: 0.72, records: 4 }],
    ['plain-a', { fill: 0.22, records: 4 }],
    ['plain-b', { fill: 0.20, records: 4 }],
  ]), 'mobile'), []);
});

// `densityShortfalls` above is silent on a product that is uniformly thin -- with no
// richer page to be sparse against, there is nothing to compare. `primaryViewFillShortfall`
// is the other half: the View the product opens on, measured on pixels (the same
// `frame-fill.mjs` expression `fillTarget` was itself measured with, back when this
// pack's own reference image still existed), against this pack's own compiled target --
// so a memorial console whose every page reads as "generously spaced" and none of them
// come close to filling the frame is no longer invisible just because it is consistent
// with itself.
test('the primary View is held to this pack\'s own fill target, not to another page', () => {
  const [finding] = primaryViewFillShortfall({
    viewId: 'digital-memorial-portal-home',
    fillTarget: 0.8646,
    fill: 0.34,
    viewportName: 'desktop',
    emptyState: false,
  });
  assert.match(finding, /^digital-memorial-portal-home carries 34% of its frame/u);
  assert.match(finding, /this pack's own reference material carried 86%/u);
  assert.match(finding, /forge explain "design carries to every page"/u);
});

test('a primary View close enough to the target is not reported', () => {
  // 0.8646 * 0.6 ≈ 0.519 -- above the floor, no finding.
  assert.deepEqual(primaryViewFillShortfall({
    viewId: 'home', fillTarget: 0.8646, fill: 0.6, viewportName: 'desktop', emptyState: false,
  }), []);
});

test('an empty-state primary View is not held to a fill target measured on a populated one', () => {
  assert.deepEqual(primaryViewFillShortfall({
    viewId: 'home', fillTarget: 0.8646, fill: 0.02, viewportName: 'desktop', emptyState: true,
  }), []);
});

test('only desktop is measured -- the target was measured on a desktop frame', () => {
  assert.deepEqual(primaryViewFillShortfall({
    viewId: 'home', fillTarget: 0.8646, fill: 0.1, viewportName: 'mobile', emptyState: false,
  }), []);
});

test('missing inputs are declined rather than guessed at', () => {
  // No primary View resolved (an empty contract, or the screenshot never got taken).
  assert.deepEqual(primaryViewFillShortfall({
    viewId: null, fillTarget: 0.8646, fill: 0.1, viewportName: 'desktop', emptyState: false,
  }), []);
  // No fillTarget -- a hand-authored `visualSystem` with none, or the CSS var absent from
  // an old build's `business-theme.css`.
  assert.deepEqual(primaryViewFillShortfall({
    viewId: 'home', fillTarget: null, fill: 0.1, viewportName: 'desktop', emptyState: false,
  }), []);
  // No fill measured (the screenshot failed).
  assert.deepEqual(primaryViewFillShortfall({
    viewId: 'home', fillTarget: 0.8646, fill: null, viewportName: 'desktop', emptyState: false,
  }), []);
});

// `fillTarget` and `primaryViewId` are the two inputs `primaryViewFillShortfall` above
// needs, and both are read from files the generated app ships rather than re-resolved
// from the pack -- `loadContractExpectations` only ever sees the generated app, never the
// forge root the pack (catalogue or `forge derive`-authored) actually lived under.
test('the fill target is read from the compiled CSS, and the primary View from the contract', async () => {
  const appRoot = await mkdtemp(path.join(tmpdir(), 'contract-expectations-'));
  await mkdir(path.join(appRoot, 'industry'), { recursive: true });
  await mkdir(path.join(appRoot, 'client/src'), { recursive: true });
  await writeFile(path.join(appRoot, 'industry/final-app-definition.json'), JSON.stringify({
    app: {
      views: [
        { id: 'digital-memorial-portal-home', type: 'Dashboard' },
        { id: 'digital-memorial-portal-memorial', type: 'EntityDetail' },
      ],
    },
  }));
  await writeFile(
    path.join(appRoot, 'client/src/business-theme.css'),
    ':root:root {\n  --business-color-accent: #2f6f5b;\n  --business-density-fill: 0.8646;\n}\n',
  );
  const expectations = await loadContractExpectations(appRoot);
  assert.equal(expectations.fillTarget, 0.8646);
  assert.equal(expectations.primaryViewId, 'digital-memorial-portal-home');
});

test('a build with no compiled fill target (an old business-theme.css, or none at all) declines rather than guesses', async () => {
  const appRoot = await mkdtemp(path.join(tmpdir(), 'contract-expectations-'));
  await mkdir(path.join(appRoot, 'industry'), { recursive: true });
  await writeFile(path.join(appRoot, 'industry/final-app-definition.json'), JSON.stringify({
    app: { views: [{ id: 'home', type: 'Dashboard' }] },
  }));
  // No client/src/business-theme.css at all.
  const expectations = await loadContractExpectations(appRoot);
  assert.equal(expectations.fillTarget, null);
  assert.equal(expectations.primaryViewId, 'home');
});
