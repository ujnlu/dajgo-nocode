import assert from 'node:assert/strict';
import { readFile } from 'node:fs/promises';
import test from 'node:test';

import { houseStyleDisagreements, sampleHouseStyle } from '../packages/shared/scripts/browser-qa-collector.mjs';

// `forge design` measures four of `design-pass.md`'s six decisions off the chosen comp and
// `scaffold` prints them back as values, so the author is told the face a page title takes,
// the frame around a record and the shape of a command. Nothing looked at whether the pages
// did it — every gate in the pass reads one page at a time, and "these two pages disagree"
// is not a question any of them can ask. A delivered restaurant shipped a sans-serif page
// title on one surface and a serif on the next, square buttons here and rounded there, and
// a Latin eyebrow on one dialog only: fifteen pages that read as fifteen products, green.
//
// Validated against a real product served from its own dev server: ten rendered pages of a
// 59-page app measured `Inter|600|none / Inter / r10|border:yes|shadow:no / r8|none` and
// reported nothing. One page rewritten with a Georgia display title and square frames was
// reported on exactly the three decisions it changed, and the fourth stayed silent.

const AGREED = {
  pageTitle: 'Inter|600|none',
  body: 'Inter',
  recordFrame: 'r10|border:yes|shadow:no',
  command: 'r8|none',
};
const uniform = count => new Map(
  Array.from({ length: count }, (_, index) => [`view-${index + 1}`, { ...AGREED }]),
);

test('a product that agrees with itself is not reported', () => {
  assert.deepEqual(houseStyleDisagreements(uniform(10)), []);
});

test('the odd page out is named, and so is the majority it disagrees with', () => {
  const pages = uniform(9);
  // The measured values of a page rewritten with a Georgia display title and square
  // frames, taken from the real run described above.
  pages.set('banquet-deposit', {
    pageTitle: 'Georgia|400|none',
    body: 'Inter',
    recordFrame: 'r0|border:yes|shadow:no',
    command: 'r0|none',
  });

  const found = houseStyleDisagreements(pages);

  assert.equal(found.length, 3, 'three decisions changed, and `body` did not');
  assert.match(found[0], /the face a page title is set in/u);
  assert.match(found[0], /Inter\|600\|none \(view-1, view-2, view-3, view-4, \+5\)/u, 'the majority, capped');
  assert.match(found[0], /Georgia\|400\|none \(banquet-deposit\)/u, 'and the page to look at');
  assert.ok(found.some(line => /the frame around a record/u.test(line)));
  assert.ok(found.some(line => /the shape of a command/u.test(line)));
  assert.ok(!found.some(line => /body text/u.test(line)), 'a decision nothing changed stays silent');
});

// A decision one page never answered is not a disagreement. A dashboard with no record
// frame and no command is a legitimate surface, and reporting its silence would make this
// argue with products that are fine.
test('a page that answers a decision with nothing is skipped for that decision', () => {
  const pages = uniform(4);
  pages.set('home', { pageTitle: AGREED.pageTitle, body: AGREED.body, recordFrame: null, command: null });

  assert.deepEqual(houseStyleDisagreements(pages), []);
});

test('a page that could not be measured does not count as a page', () => {
  const pages = uniform(3);
  pages.set('broken', null);

  assert.deepEqual(houseStyleDisagreements(pages), []);
});

// With two surfaces there is no majority for one of them to be the odd one out, and a
// two-page product has nothing this check can usefully say.
test('under three measured pages there is no majority to disagree with', () => {
  const pages = uniform(1);
  pages.set('other', { ...AGREED, pageTitle: 'Georgia|400|none' });

  assert.deepEqual(houseStyleDisagreements(pages), []);
});

test('the measurement runs on the view surface and reaches the audit', async () => {
  const collector = await readFile(
    new URL('../packages/shared/scripts/browser-qa-collector.mjs', import.meta.url),
    'utf8',
  );
  const measured = /export async function renderedHouseStyle\(surface\) \{[\s\S]*?\n\}\n/u.exec(collector)?.[0] ?? '';
  // The sample itself lives beside it rather than inside it, so that the tests above can
  // run it against a DOM. That split is the thing to hold: what is serialised into the
  // browser has to be the same function those tests exercise, passed by reference.
  const sample = /export function sampleHouseStyle\(element\) \{[\s\S]*?\n\}\n/u.exec(collector)?.[0] ?? '';

  assert.notEqual(measured, '', 'the measurement is one readable block');
  assert.notEqual(sample, '', 'and the sample is another');
  assert.match(measured, /surface\.evaluate\(sampleHouseStyle\)/u, 'the view surface, not the page — the shell is on every page');
  assert.match(sample, /window\.getComputedStyle/u, 'computed style, not class names');
  // Scale is allowed to differ between a dashboard heading and a detail heading; the face
  // is the decision. Reporting size would report every product.
  assert.doesNotMatch(sample, /pageTitle: [\s\S]{0,80}fontSize/u, 'the role, not the size');

  assert.match(collector, /observedHouseStyles\.set\(/u, 'collected per destination');
  assert.match(
    collector,
    /routeStateFailures\.push\(\.\.\.houseStyleDisagreements\(observedHouseStyles\)\);/u,
    'and judged after the loop, because it is the one question about the product',
  );
});


// --- what the sample reads a page title off -------------------------------------
//
// `sampleHouseStyle` runs inside the browser, so it is exercised here against a DOM small
// enough to write out: the handful of members it touches, and nothing else. The stub is
// the point — the defect below is one a stub can hold and a real page cannot be made to
// hold on demand.
function stubDom(nodes) {
  const make = spec => ({
    tagName: (spec.tag ?? 'span').toUpperCase(),
    style: {
      fontSize: `${spec.size}px`,
      fontFamily: spec.face,
      fontWeight: String(spec.weight ?? 400),
      textTransform: spec.transform ?? 'none',
      borderTopWidth: '0px',
      borderTopLeftRadius: `${spec.radius ?? 0}px`,
      boxShadow: 'none',
      backgroundColor: 'rgba(0, 0, 0, 0)',
      paddingLeft: '0px',
      cursor: 'auto',
    },
    childNodes: [{ nodeType: 3, textContent: spec.text ?? 'x' }],
    getBoundingClientRect: () => ({ width: spec.width ?? 100, height: spec.height ?? 20 }),
    matches(selector) {
      const tag = this.tagName.toLowerCase();
      return selector.split(',').map(part => part.trim()).some(part => part === tag
        || (part === '[role="heading"]' && spec.role === 'heading'));
    },
    getAttribute: name => (name === 'aria-level' ? spec.level ?? null : null),
    // The one ancestor question the sample asks. `utility: true` puts the node inside a
    // `[data-business-utility]`, which is how a real page marks an image-zoom or a copy
    // control -- see the test below for what counting one as a command did.
    closest: selector => (selector === '[data-business-utility]' && spec.utility ? {} : null),
    parentElement: null,
  });
  const built = nodes.map(make);
  return { root: { querySelectorAll: () => built }, built };
}

function withStubbedWindow(run) {
  const had = Object.hasOwn(globalThis, 'window');
  const previous = globalThis.window;
  globalThis.window = { getComputedStyle: node => node.style };
  try {
    return run();
  } finally {
    if (had) globalThis.window = previous;
    else delete globalThis.window;
  }
}

// A dashboard sets the count it is *about* one step larger than its own page title, in
// the utility face. Reading "the biggest text on the page" therefore read the numeral,
// and every dashboard in the corpus disagreed with every other page in its own product.
// Measured on a real ToC storefront: 30px IBM Plex Mono numerals on the operations page
// against a 24px Source Serif 4 <h1> that matched all seventeen other routes.
test('a page title is read off the heading, not off the biggest text on the page', () => {
  const { root } = stubDom([
    { tag: 'h1', size: 24, face: '"Source Serif 4", Georgia, serif', weight: 600, text: '运营总览' },
    { tag: 'span', size: 30, face: '"IBM Plex Mono", monospace', weight: 600, text: '3' },
    { tag: 'span', size: 30, face: '"IBM Plex Mono", monospace', weight: 600, text: '0' },
    { tag: 'p', size: 14, face: 'Inter, sans-serif', text: '本周出货' },
  ]);
  const sample = withStubbedWindow(() => sampleHouseStyle(root));
  assert.equal(sample.pageTitle, 'Source Serif 4|600|none');
});

// The same page as any other route in that product, so the cross-page check stays quiet.
test('a dashboard and a list in one product agree about their page title', () => {
  const dashboard = stubDom([
    { tag: 'h1', size: 24, face: '"Source Serif 4", Georgia, serif', weight: 600, text: '运营总览' },
    { tag: 'span', size: 30, face: '"IBM Plex Mono", monospace', weight: 600, text: '3' },
  ]).root;
  const list = stubDom([
    { tag: 'h1', size: 24, face: '"Source Serif 4", Georgia, serif', weight: 600, text: '咖啡豆目录' },
    { tag: 'td', size: 14, face: 'Inter, sans-serif', text: '云南' },
  ]).root;
  const [a, b] = withStubbedWindow(() => [sampleHouseStyle(dashboard), sampleHouseStyle(list)]);
  assert.equal(a.pageTitle, b.pageTitle);
  assert.deepEqual(
    houseStyleDisagreements(new Map([['ops-overview', a], ['bean-catalog', b], ['stores', b], ['home', b]])),
    [],
  );
});

// A real disagreement still has to be reported, or the fix above would have replaced a
// false positive with a blind spot.
test('a genuinely different heading face is still reported', () => {
  // Both pages share a body face, so the only decision left to disagree about is the one
  // under test — otherwise this asserts a count that three other decisions also move.
  const prose = { tag: 'p', size: 14, face: 'Inter, sans-serif', text: '一段正文，长到足以成为页面上最常见的字面。' };
  const serif = stubDom([
    { tag: 'h1', size: 24, face: '"Source Serif 4", Georgia, serif', weight: 600, text: 'a' },
    prose,
  ]).root;
  const grotesque = stubDom([
    { tag: 'h1', size: 24, face: 'Inter, sans-serif', weight: 700, text: 'b' },
    prose,
  ]).root;
  const [ok, odd] = withStubbedWindow(() => [sampleHouseStyle(serif), sampleHouseStyle(grotesque)]);
  const found = houseStyleDisagreements(new Map([
    ['home', ok], ['a', ok], ['b', ok], ['c', ok], ['odd-one-out', odd],
  ]));
  assert.equal(found.length, 1);
  assert.match(found[0], /the face a page title is set in/u);
  assert.match(found[0], /Inter\|700\|none \(odd-one-out\)/u);
});

// Headings do not all have to be `<h1>`. A section-titled page answers the decision off
// its shallowest level, and the largest heading within that level.
test('an h2-only page answers with its h2, and an h1 outranks a larger h2', () => {
  const sections = stubDom([
    { tag: 'h2', size: 20, face: 'Inter, sans-serif', weight: 600, text: '本周' },
    { tag: 'h2', size: 28, face: 'Inter, sans-serif', weight: 600, text: '总览' },
  ]).root;
  const both = stubDom([
    { tag: 'h1', size: 18, face: '"Source Serif 4", serif', weight: 600, text: '标题' },
    { tag: 'h2', size: 40, face: 'Inter, sans-serif', weight: 700, text: '大字' },
  ]).root;
  const [a, b] = withStubbedWindow(() => [sampleHouseStyle(sections), sampleHouseStyle(both)]);
  assert.equal(a.pageTitle, 'Inter|600|none', 'the largest h2 when there is no h1');
  assert.equal(b.pageTitle, 'Source Serif 4|600|none', 'the h1, though the h2 is larger');
});

// A page with no heading at all keeps the old reading rather than answering `null`: the
// cross-page check skips a decision a page never answered, and silence there would drop
// real disagreements on heading-less surfaces.
test('a page with no heading falls back to its largest text', () => {
  const headless = stubDom([
    { tag: 'span', size: 30, face: '"IBM Plex Mono", monospace', weight: 600, text: '3' },
    { tag: 'p', size: 14, face: 'Inter, sans-serif', text: 'x' },
  ]).root;
  const sample = withStubbedWindow(() => sampleHouseStyle(headless));
  assert.equal(sample.pageTitle, 'IBM Plex Mono|600|none');
});

// --- what counts as a command ---------------------------------------------------
//
// The command shape is decided by majority, so what gets a vote is the whole question. A
// utility control -- zoom this image, copy this id -- is not something the product does,
// and the rest of the pass has always said so: `visibleBusinessActionTargets` and the
// navigation audit both refuse to name a `[data-business-utility]` descendant as a
// business action. This loop was the one place that still counted them.
//
// Measured on a delivered ToC coffee product: the landing page draws eight square
// image-zoom buttons around its gallery and two rounded calls to action. The eight
// outvoted the two, `home` reported `r0|none`, and the other seventeen routes reported
// `r4|none` and agreed with each other and with the two real buttons on `home` itself.
// One acceptance blocker, on a page whose design was correct.
const CTA = { tag: 'button', size: 14, face: 'Inter, sans-serif', text: '立即咨询', radius: 4 };
const ZOOM = {
  tag: 'button', size: 14, face: 'Inter, sans-serif', text: '', radius: 0, utility: true,
};

test('an image-zoom button does not get a vote on the shape of a command', () => {
  const gallery = stubDom([
    { tag: 'h1', size: 24, face: 'Inter, sans-serif', weight: 600, text: '首页' },
    CTA, CTA,
    ZOOM, ZOOM, ZOOM, ZOOM, ZOOM, ZOOM, ZOOM, ZOOM,
  ]).root;
  const sample = withStubbedWindow(() => sampleHouseStyle(gallery));
  assert.equal(sample.command, 'r4|none', 'the two real buttons, not the eight utilities');
});

// And the product-level check the blocker was actually reported through.
test('a landing page full of utility controls no longer disagrees with its own product', () => {
  const listing = stubDom([
    { tag: 'h1', size: 24, face: 'Inter, sans-serif', weight: 600, text: '咖啡豆目录' },
    CTA,
  ]).root;
  const home = stubDom([
    { tag: 'h1', size: 24, face: 'Inter, sans-serif', weight: 600, text: '首页' },
    CTA, CTA,
    ZOOM, ZOOM, ZOOM, ZOOM, ZOOM, ZOOM, ZOOM, ZOOM,
  ]).root;
  const [rest, landing] = withStubbedWindow(() => [sampleHouseStyle(listing), sampleHouseStyle(home)]);
  assert.deepEqual(
    houseStyleDisagreements(new Map([
      ['bean-catalog', rest], ['subscription-plans', rest], ['stores', rest], ['story-list', rest],
      ['home', landing],
    ])),
    [],
  );
});

// The blind spot this could have opened instead. A product that really does draw square
// buttons on one page and rounded ones everywhere else is still reported -- the exclusion
// is about what the element is, not about making the check quieter.
test('a page whose real buttons disagree is still reported', () => {
  const rounded = stubDom([
    { tag: 'h1', size: 24, face: 'Inter, sans-serif', weight: 600, text: 'a' },
    CTA,
  ]).root;
  const square = stubDom([
    { tag: 'h1', size: 24, face: 'Inter, sans-serif', weight: 600, text: 'b' },
    { ...CTA, radius: 0 },
    ZOOM, ZOOM,
  ]).root;
  const [ok, odd] = withStubbedWindow(() => [sampleHouseStyle(rounded), sampleHouseStyle(square)]);
  const found = houseStyleDisagreements(new Map([
    ['a', ok], ['b', ok], ['c', ok], ['d', ok], ['odd-one-out', odd],
  ]));
  assert.equal(found.length, 1);
  assert.match(found[0], /the shape of a command/u);
  assert.match(found[0], /r0\|none \(odd-one-out\)/u);
});
