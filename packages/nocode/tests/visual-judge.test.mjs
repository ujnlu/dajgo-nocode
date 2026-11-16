// Mutation tests for the visual judge.
//
// The question a scoring pass has to answer about itself is not "does it fire" — any
// threshold fires on something — but "does it stay silent on a page that is fine, and
// does breaking one thing move exactly the dimension that thing belongs to". Both
// failure modes are real here and both were shipped at least once: an early cut scored a
// visibly-broken app at 97 because every layout check was gated on a QA marker one
// archetype does not emit, and it reported `imagery: 1 broken` on three images that had
// simply not finished decoding when the probe ran.
//
// So the fixture is a REAL observation — captured from a generated app's `appointment-list`
// at 1440x900, not hand-written — and the first assertion is that it produces no findings
// at all. Every mutation then edits exactly one measurement in a copy of it and declares
// which dimensions may speak. A mutation that wakes a dimension it did not declare is a
// false positive, and the test says so by name.

import { readFile } from 'node:fs/promises';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import test from 'node:test';
import assert from 'node:assert/strict';

import {
  THRESHOLDS, fillMetrics, typeScale, primaryControls,
  scoreView, scoreApp, signatureShares, isCollectionView, viewTypeTokens,
} from '../scripts/lib/visual-score.mjs';
import { probeSource } from '../scripts/lib/visual-probe.mjs';
import { loadChromium, VIEWPORTS } from '../scripts/visual-judge.mjs';
import { scratchDir } from './paths.mjs';

const here = path.dirname(fileURLToPath(import.meta.url));
const FIXTURE = path.join(here, 'fixtures/visual-observation-list.json');
const VIEW = { viewId: 'appointment-list', viewport: 'desktop', appContext: { viewType: 'EntityList' } };

const baseline = JSON.parse(await readFile(FIXTURE, 'utf8'));
const clone = () => structuredClone(baseline);
const dimensionsOf = result => [...new Set(result.findings.map(finding => finding.dimension))].sort();
const score = (observation, options = {}) => scoreView(observation, { ...VIEW, ...options });

test('the captured observation is a clean page: no findings, full score', () => {
  const result = score(baseline);
  assert.deepEqual(result.findings, [], `clean page produced: ${dimensionsOf(result).join(', ')}`);
  assert.equal(result.score, 100);
});

test('a clean page stays clean at 390px too', () => {
  assert.deepEqual(score(baseline, { viewport: 'mobile' }).findings, []);
});

test('the release sweep includes the rubric widths from 320 through desktop', async () => {
  assert.deepEqual(VIEWPORTS.compactMobile, { width: 320, height: 844 });
  assert.equal(VIEWPORTS.mobile.width, 390);
  assert.equal(VIEWPORTS.tablet.width, 768);
  assert.equal(VIEWPORTS.desktop.width, 1440);
  const cli = await readFile(new URL('../nocode.mjs', import.meta.url), 'utf8');
  assert.match(cli, /flag\('viewports', 'desktop,mobile'\)/u,
    'the 320px profile exists but a default release run never measures it');
});

// Each entry breaks exactly one measurement. `expect` is the complete set of dimensions
// allowed to speak — listing two is how genuinely coupled measurements are documented
// rather than hidden, and every entry here that lists one means one.
const MUTATIONS = [
  {
    name: 'a page wider than its window',
    dimension: 'overflow',
    expect: ['overflow'],
    apply: observation => {
      observation.document.scrollWidth = observation.document.clientWidth + 320;
      observation.overflowing = [{ element: 'table', right: 1760 }];
    },
  },
  {
    name: 'ink spread thinly over the whole column',
    dimension: 'fill',
    expect: ['fill'],
    // One inked cell per row: the column is covered top to bottom, so the dead-tail
    // measurement is untouched and only the fill floor should react.
    apply: observation => { observation.ink.surfaceRowProfile = observation.ink.surfaceRowProfile.map(() => 1); },
  },
  {
    name: 'content that stops a third of the way down',
    dimension: 'whitespace',
    expect: ['whitespace'],
    apply: observation => {
      const rows = observation.ink.surfaceRowProfile.length;
      observation.ink.surfaceRowProfile = observation.ink.surfaceRowProfile
        .map((value, index) => (index < Math.floor(rows * 0.35) ? observation.ink.surfaceCols : 0));
    },
  },
  {
    name: 'one type size for the whole page',
    dimension: 'hierarchy',
    expect: ['hierarchy'],
    apply: observation => { observation.typography = [{ px: 14, weight: '400', count: 40, chars: 400, sample: 'x' }]; },
  },
  {
    name: 'grey-on-grey body text',
    dimension: 'contrast',
    expect: ['contrast'],
    apply: observation => {
      observation.contrast.push({ element: 'span "预约号"', ratio: 2.1, fontPx: 14, large: false });
    },
  },
  {
    name: 'a label cut off by its own box',
    dimension: 'clipping',
    expect: ['clipping'],
    apply: observation => {
      observation.clipped = [{ element: 'span "接诊医生"', axis: 'x', scroll: 180, client: 90, ellipsis: false }];
    },
  },
  {
    name: 'every control outlined, none filled',
    dimension: 'cta',
    expect: ['cta'],
    apply: observation => {
      observation.controls = observation.controls.map(control => ({ ...control, filled: false, action: 'create' }));
    },
  },
  {
    name: 'no records and no empty state',
    dimension: 'emptyState',
    expect: ['emptyState'],
    apply: observation => {
      observation.records = { count: 0, fieldMarkers: 0, emptyStateMarked: false, emptyStateVisible: false };
      observation.columns = [];
    },
  },
  {
    name: 'a column blank on every row',
    dimension: 'blankColumn',
    expect: ['blankColumn'],
    apply: observation => { observation.columns.push({ field: 'phone', total: 6, filled: 0 }); },
  },
  {
    name: 'an image that 404s',
    dimension: 'imagery',
    expect: ['imagery'],
    apply: observation => { observation.images = { count: 3, broken: 1, pending: 0, tiny: 0 }; },
  },
  {
    name: 'a 28px row action on a phone',
    dimension: 'responsive',
    measures: 'tap target height',
    expect: ['responsive'],
    viewport: 'mobile',
    apply: observation => {
      observation.controls.push({
        element: 'button "编辑"', action: 'update', text: '编辑',
        width: 48, height: 28, top: 400, left: 20, inNav: false, filled: false,
        backgroundDistance: 10, area: 1344,
      });
    },
  },
  {
    // The delivered case, to the pixel. 44 tall because the template's
    // `(pointer: coarse)` rule pins `min-height` and nothing else; 36 wide because
    // neither that rule nor this check ever looked at the other edge. A gate that reads
    // `height` alone calls this control fine.
    name: 'a 36x44 text action on a phone',
    dimension: 'responsive',
    measures: 'tap target width',
    expect: ['responsive'],
    viewport: 'mobile',
    apply: observation => {
      observation.controls.push({
        element: 'a "去处理"', action: null, text: '去处理',
        width: 36, height: 44, top: 400, left: 20, inNav: false, filled: false,
        backgroundDistance: 4, area: 1584,
      });
    },
  },
  {
    name: 'a third of the page rendering at 12px on a phone',
    dimension: 'legibility',
    expect: ['legibility'],
    viewport: 'mobile',
    // The shape the rubric named `系统性12-13px文本`: not one small badge but the
    // stacked-row labels, captions and badges together. The scale is untouched — 24/14/12
    // is still three steps and still a 1.7x heading — which is exactly why `typeScale`
    // could never have caught it.
    apply: observation => {
      observation.typography = observation.typography.map(step => step.px === 14 && step.count > 20
        ? { ...step, px: 12 }
        : step);
    },
  },
  {
    name: 'rendered rows the record query cannot see',
    dimension: 'markers',
    expect: ['markers'],
    // The real defect this dimension was written for: the Kanban adapter renders cards
    // with field markers and no `data-record-id`, so every record-level check downstream
    // reads the surface as empty.
    apply: observation => { observation.records = { ...observation.records, count: 0 }; },
  },
  {
    name: 'a photo column printing its URL',
    dimension: 'rawValue',
    expect: ['rawValue'],
    apply: observation => {
      observation.rawValues = [
        { kind: 'url', field: 'photo', element: 'span', sample: 'https://images.unsplash.com/photo-1560472354' },
        { kind: 'url', field: 'photo', element: 'span', sample: 'https://images.unsplash.com/photo-1476224203' },
      ];
    },
  },
];

// The other half of every mutation above: the captured page, re-scored at 390px, may not
// trip the two checks that only exist at that viewport. Both thresholds were calibrated
// against this same observation — it renders 7 of 74 text nodes under 14px and misses the
// tap floor on 0 of its 19 controls — so a gate that fires here is a gate that would fire
// on every product, and the ones it then reports would be read as noise.
test('the captured observation stays silent on the mobile-only checks', () => {
  const fired = dimensionsOf(score(clone(), { viewport: 'mobile' }));
  for (const dimension of ['legibility', 'responsive']) {
    assert.ok(!fired.includes(dimension),
      `${dimension} fires on a clean page at 390px: ${fired.join(', ')}`);
  }
});

for (const mutation of MUTATIONS) {
  test(`mutation: ${mutation.name} → ${mutation.dimension}`, () => {
    const observation = clone();
    mutation.apply(observation);
    const result = score(observation, mutation.viewport ? { viewport: mutation.viewport } : {});
    const fired = dimensionsOf(result);
    assert.ok(fired.includes(mutation.dimension),
      `expected "${mutation.dimension}", got: ${fired.join(', ') || '(silence)'}`);
    const unexpected = fired.filter(dimension => !mutation.expect.includes(dimension));
    assert.deepEqual(unexpected, [],
      `false positive: breaking ${mutation.dimension} also woke ${unexpected.join(', ')}`);
    assert.ok(result.score < 100, 'a finding has to cost something');
  });
}

// One mutation per *measurement*, not per dimension. The two are the same thing until a
// dimension carries more than one measurement, and `responsive` now does: a control can
// miss the tap floor on its height or on its width, the fixes are different, and a gate
// reading one axis passed the delivered 36x44 case while a height mutation went on
// proving the dimension worked. So a dimension may appear twice only when each entry says
// which measurement it is about — the guard is still that no two mutations test the same
// thing, which is what makes an uncovered measurement visible.
test('every mutation names a measurement the scorer can actually produce, and covers each once', () => {
  const named = MUTATIONS.map(mutation => `${mutation.dimension}/${mutation.measures ?? ''}`);
  assert.equal(new Set(named).size, named.length, 'two mutations claim the same measurement');
  const repeated = MUTATIONS.filter(mutation =>
    MUTATIONS.filter(other => other.dimension === mutation.dimension).length > 1);
  for (const mutation of repeated) {
    assert.ok(mutation.measures,
      `${mutation.dimension} has more than one mutation, so each has to name its measurement`);
  }
});

// ---- the false positives that shipped, kept as tests ------------------------------

test('an image still decoding is not a broken image', () => {
  const observation = clone();
  observation.images = { count: 3, broken: 0, pending: 3, tiny: 0 };
  assert.deepEqual(score(observation).findings, [],
    'pending images were once reported as failures; the probe reports them separately now');
});

test('a Dashboard with no records is not an empty state', () => {
  const observation = clone();
  observation.records = { count: 0, fieldMarkers: 0, emptyStateMarked: false, emptyStateVisible: false };
  observation.columns = [];
  const asDashboard = scoreView(observation, { ...VIEW, appContext: { viewType: 'Dashboard' } });
  assert.deepEqual(dimensionsOf(asDashboard), [],
    'a dashboard shows aggregates, not rows — "no records" is not a defect there');
  const asList = scoreView(observation, { ...VIEW, appContext: { viewType: 'EntityList' } });
  assert.ok(dimensionsOf(asList).includes('emptyState'), 'the same page as a list still reports');
});

test('"Dashboard" does not contain a "board"', () => {
  // Substring matching classified the one archetype that legitimately renders no
  // records as one that must render records.
  assert.equal(isCollectionView('Dashboard'), false);
  assert.equal(isCollectionView('KanbanBoard'), true);
  assert.equal(isCollectionView('TerritoryBoardView'), true);
  assert.equal(isCollectionView('EntityDetail'), false);
  assert.equal(isCollectionView('entity-list'), true);
  assert.deepEqual(viewTypeTokens('SLAMonitorView'), ['sla', 'monitor', 'view']);
  // An unrecognised type stays silent rather than inventing a finding: the raw view-type
  // vocabulary is open-ended, so guessing wrong here costs trust on every run.
  assert.equal(isCollectionView('WeldSeamInspectionSurface'), false);
  assert.equal(isCollectionView(undefined), false);
});

test('an empty page drawn on purpose is not judged for its layout', () => {
  const observation = clone();
  observation.records = { count: 0, fieldMarkers: 0, emptyStateMarked: true, emptyStateVisible: true };
  observation.columns = [];
  observation.ink.surfaceRowProfile = observation.ink.surfaceRowProfile.map((value, index) => (index < 6 ? value : 0));
  assert.deepEqual(dimensionsOf(score(observation)), [],
    'an empty state is low-fill by construction — charging it for that is charging it for working');
});

// ---- the measurements themselves ---------------------------------------------------

test('dead tail is measured from the last inked row, not from total coverage', () => {
  const rows = new Array(48).fill(0).map((value, index) => (index < 24 ? 26 : 0));
  const metrics = fillMetrics({ ink: { surfaceRowProfile: rows, surfaceCols: 26 } });
  assert.equal(metrics.lastInkedRow, 23);
  assert.equal(metrics.deadTail, 0.5);
  assert.equal(metrics.fill, 0.5);
});

test('a full-height sidebar column cannot pass for a full page', () => {
  // The bug this asserts against: one inked column running the whole page height made
  // dead-tail exactly 0 on every desktop view, and the score agreed with nothing.
  const rows = new Array(48).fill(0).map((value, index) => (index < 10 ? 26 : 1));
  const metrics = fillMetrics({ ink: { surfaceRowProfile: rows, surfaceCols: 26 } });
  assert.equal(metrics.lastInkedRow, 47, 'the probe must not hand the surface its neighbour\'s ink');
  assert.ok(metrics.fill < 0.3);
});

test('body size is the size most characters are set in, not the most common element', () => {
  const scale = typeScale({
    typography: [
      { px: 30, weight: '600', count: 1, chars: 8 },
      { px: 15, weight: '400', count: 4, chars: 600 },
      { px: 11, weight: '400', count: 40, chars: 90 },
    ],
  });
  assert.equal(scale.bodyPx, 15);
  assert.equal(scale.maxPx, 30);
  assert.equal(scale.steps, 3);
  assert.equal(scale.ratio, 2);
});

test('a primary control is filled, large enough and distinct from the page behind it', () => {
  const control = { inNav: false, filled: true, backgroundDistance: 90, area: 3000 };
  assert.equal(primaryControls({ controls: [control] }).length, 1);
  assert.equal(primaryControls({ controls: [{ ...control, inNav: true }] }).length, 0);
  assert.equal(primaryControls({ controls: [{ ...control, backgroundDistance: 8 }] }).length, 0);
  assert.equal(primaryControls({ controls: [{ ...control, area: 100 }] }).length, 0);
});

test('repetition is a share of the whole product, and only desktop votes', () => {
  const entries = [
    { viewId: 'a', viewport: 'desktop', observation: { signature: 'S' } },
    { viewId: 'b', viewport: 'desktop', observation: { signature: 'S' } },
    { viewId: 'c', viewport: 'desktop', observation: { signature: 'T' } },
  ];
  const shares = signatureShares(entries);
  assert.equal(shares.get('a').count, 2);
  assert.deepEqual(shares.get('a').peers, ['b']);
  assert.ok(Math.abs(shares.get('a').ratio - 2 / 3) < 1e-9);
  assert.equal(shares.get('c').count, 1);
});

test('a view scores as its worst viewport, not the average of them', () => {
  const broken = clone();
  broken.document.scrollWidth = broken.document.clientWidth + 400;
  const app = scoreApp([
    { viewId: 'v', viewport: 'desktop', viewType: 'EntityList', observation: baseline },
    { viewId: 'v', viewport: 'mobile', viewType: 'EntityList', observation: broken },
  ]);
  const mobile = app.views.find(view => view.viewport === 'mobile');
  assert.ok(mobile.score < 100);
  assert.equal(app.score, mobile.score,
    'averaging a broken phone layout with its working desktop twin is how the phone layout disappears');
});

test('a value that did not survive formatting outranks one that is merely ugly', () => {
  const ugly = clone();
  ugly.rawValues = [{ kind: 'url', field: 'photo', element: 'span', sample: 'https://example.com/a.jpg' }];
  const broken = clone();
  broken.rawValues = [{ kind: 'placeholder', field: 'doctor', element: 'span', sample: '[object Object]' }];
  const severityOf = observation => score(observation).findings
    .find(item => item.dimension === 'rawValue')?.severity;
  assert.equal(severityOf(ugly), 'major', 'a URL in a cell is legible, just wrong');
  assert.equal(severityOf(broken), 'blocker', 'nobody can read a value back out of [object Object]');
});

test('a cell holding a picture is a filled cell', () => {
  // Found by the judge, on the page the judge had just been used to fix: rendering an
  // image column as a thumbnail emptied its `textContent`, and a fill counter reading
  // only text reported the repaired column as blank on every row. The browser-QA
  // collector's `carriesValue` had this right already; this half did not.
  const source = probeSource();
  assert.match(source, /carriesMedia\(node\)/u, 'the media check has to reach the fill counter');
  assert.match(source, /const VALUE_MEDIA = 'img\[src\]/u,
    'a picture, a video and a canvas are values a cell can hold instead of text');
  assert.doesNotMatch(source, /const meaningful = text !== ''[^;]*;\s*\n\s*if \(meaningful\) /u,
    'text alone must not decide whether a cell is filled');
});

test('a URL is only a finding where the page is not already a link', () => {
  // The probe, not the scorer, draws this line -- an anchor labelled with its own
  // address is what a `url` field is supposed to look like, and a scorer that saw the
  // text without the element could not tell the two apart. Asserted on the probe source
  // because the alternative is a browser run for a one-line rule.
  const source = probeSource();
  assert.match(source, /closest\(skipInside\)/u, 'the skip list has to be applied, not just declared');
  assert.match(source, /const skipInside = 'a, code, pre/u,
    'an anchor, a code sample and a stylesheet are the three places a URL belongs');
});

test('an observation from before the raw-value probe scores as silence, not as a defect', () => {
  // Every recorded fixture predates a new probe field. Reading a missing array as an
  // empty one is what keeps an old observation replayable; reading it as `undefined`
  // and calling `.filter` on it is how a scorer stops being able to open its own
  // regression corpus.
  const old = clone();
  delete old.rawValues;
  assert.deepEqual(score(old).findings, []);
});

test('a page measured mid-load is unmeasured, not empty', () => {
  // The real shape of this false positive, reproduced: a skeleton renders inside `main`
  // and `[data-view-id]`, so the marker wait in `settle()` returns on it, and every
  // geometry check then reads zeros. Scored, `clinic-list` at 1440 came back with a
  // 1.00 dead tail and an empty-state finding off a page that was simply still fetching.
  const loading = clone();
  loading.busy = true;
  loading.ink.surfaceInk = 0;
  loading.ink.surfaceRowProfile = loading.ink.surfaceRowProfile.map(() => 0);
  loading.records = { count: 0, fieldMarkers: 0, emptyStateMarked: false, emptyStateVisible: false };
  const result = score(loading);
  assert.deepEqual(result.findings, [],
    `a skeleton was graded as a page: ${dimensionsOf(result).join(', ')}`);
  assert.equal(result.score, null, 'an unmeasured page must not carry a number');
  assert.equal(result.unmeasured, 'still-loading');

  // The same observation with `busy` cleared IS the broken page, so the branch is doing
  // the work -- it is not that these zeros were unreportable to begin with.
  const settled = structuredClone(loading);
  settled.busy = false;
  assert.ok(score(settled).findings.length > 0);
});

test('an unmeasured page neither lifts nor sinks the app score', () => {
  const loading = clone();
  loading.busy = true;
  loading.ink.surfaceRowProfile = loading.ink.surfaceRowProfile.map(() => 0);
  const broken = clone();
  broken.document.scrollWidth = broken.document.clientWidth + 400;
  const entries = [
    { viewId: 'a', viewport: 'desktop', viewType: 'EntityList', observation: broken },
    { viewId: 'b', viewport: 'desktop', viewType: 'EntityList', observation: loading },
  ];
  const app = scoreApp(entries);
  const only = scoreApp(entries.slice(0, 1));
  assert.equal(app.score, only.score, 'the loading page moved the average it was excluded from');
  assert.deepEqual(app.unmeasured, [{ viewId: 'b', viewport: 'desktop', why: 'still-loading' }]);
  assert.ok(!app.worst.some(view => view.viewId === 'b'), 'an unmeasured page cannot be among the worst');
});

test('the report carries which role was measured', () => {
  const other = clone();
  other.role = 'reception';
  const app = scoreApp([
    { viewId: 'a', viewport: 'desktop', viewType: 'EntityList', observation: { ...baseline, role: 'reception' } },
    { viewId: 'b', viewport: 'desktop', viewType: 'EntityList', observation: { ...baseline, role: 'reception' } },
  ]);
  assert.deepEqual(app.roles, ['reception'],
    'two runs under different roles are two different products, and a comparison without the role compares them as one');
});

test('severity escalates with the magnitude of the same measurement', () => {
  const near = clone();
  const far = clone();
  const rows = near.ink.surfaceRowProfile.length;
  const paint = (observation, share) => {
    observation.ink.surfaceRowProfile = observation.ink.surfaceRowProfile
      .map((value, index) => (index < Math.floor(rows * share) ? observation.ink.surfaceCols : 0));
  };
  paint(near, 1 - (THRESHOLDS.deadTailFloor + 0.05));
  paint(far, 1 - (THRESHOLDS.deadTailSevere + 0.1));
  const severityOf = observation => score(observation).findings.find(finding => finding.dimension === 'whitespace')?.severity;
  assert.equal(severityOf(near), 'major');
  assert.equal(severityOf(far), 'blocker');
  assert.ok(score(far).score < score(near).score);
});

test('every finding carries somewhere to go and something to do', () => {
  const observation = clone();
  observation.document.scrollWidth = observation.document.clientWidth + 400;
  observation.contrast.push({ element: 'span "x"', ratio: 1.9, fontPx: 13, large: false });
  observation.columns.push({ field: 'phone', total: 6, filled: 0 });
  for (const finding of score(observation).findings) {
    assert.ok(finding.fix && finding.fix.length > 20, `${finding.dimension} has no fix`);
    assert.equal(finding.viewId, 'appointment-list');
    assert.equal(finding.viewport, 'desktop');
    assert.ok(['blocker', 'major', 'minor'].includes(finding.severity));
  }
});

// ---- the probe -----------------------------------------------------------------------

test('the probe source is valid JavaScript', () => {
  // It is a template literal compiled to a string and handed to `page.evaluate`, so a
  // stray backtick inside one of its own comments truncates it — twice now, and both
  // times the failure surfaced as an unrelated-looking syntax error from inside Chromium.
  const source = probeSource();
  assert.doesNotThrow(() => new Function(source));
  assert.ok(source.length > 5000);
});

test('the probe reads its two field markers as the different things they are', () => {
  const source = probeSource();
  // `data-field-name` marks the declared column (it is on the `th`); `data-field-value`
  // marks a cell, and its attribute value is the field's NAME. Reading a value off the
  // header returned the column label and scored every column as filled, which is why a
  // column blank on every row was unreportable.
  assert.match(source, /querySelectorAll\('\[data-field-name\]'\)/u);
  assert.match(source, /querySelectorAll\('\[data-field-value\]'\)/u);
  assert.doesNotMatch(source, /getAttribute\('data-field-value'\)\s*\?\?\s*[a-zA-Z.]*textContent/u);
});

test('the probe is parameterised, not hard-coded, on grid and signature depth', () => {
  assert.ok(probeSource({ inkGridCols: 8 }).includes('GRID_COLS = 8'));
  assert.ok(probeSource({ signatureDepth: 2 }).includes('SIGNATURE_DEPTH = 2'));
});

test('the shared-install override may be a package directory, which is the value the docs give', async () => {
  // `references/visual-judge-log.md` tells a checkout to point `DAJGO_PLAYWRIGHT_CORE`
  // at "a shared install" so it does not need a second copy of a 40MB package. A shared
  // install is a directory, and `import()` of a directory throws
  // ERR_UNSUPPORTED_DIR_IMPORT — ESM has no directory resolution. So the one value the
  // documentation gives was the one value that could not work, and the failure named the
  // import system rather than the variable, which on a machine that has a browser reads
  // as "no browser here".
  //
  // A stub rather than the real playwright-core: what broke is whether a directory
  // *resolves*, and a test that needs a 40MB optional dependency installed to run is a
  // test that gets skipped on the machines that most need it.
  const { mkdtemp, mkdir, writeFile } = await import('node:fs/promises');
  const { tmpdir } = await import('node:os');
  const pkg = path.join(await scratchDir('pw-core-'), 'playwright-core');
  await mkdir(pkg, { recursive: true });
  await writeFile(path.join(pkg, 'package.json'), JSON.stringify({ name: 'playwright-core-stub', main: 'index.js' }));
  await writeFile(path.join(pkg, 'index.js'), 'module.exports = { chromium: { marker: "stub" } };\n');

  const previous = process.env.DAJGO_PLAYWRIGHT_CORE;
  try {
    process.env.DAJGO_PLAYWRIGHT_CORE = pkg;
    assert.equal((await loadChromium()).marker, 'stub',
      'a directory override must resolve through its own package main');
    // And the file path — what a caller reaches for once the documented form has failed
    // them — keeps working, so the fix takes nothing away.
    process.env.DAJGO_PLAYWRIGHT_CORE = path.join(pkg, 'index.js');
    assert.equal((await loadChromium()).marker, 'stub', 'a file override must keep working');
  } finally {
    if (previous === undefined) delete process.env.DAJGO_PLAYWRIGHT_CORE;
    else process.env.DAJGO_PLAYWRIGHT_CORE = previous;
  }
});

// --- the page the judge did not ask for -------------------------------------------
//
// The expensive one. `routesFor` used to build `/${view.id}`, and on the 59-module hotel
// PRD 55 of 60 Views declare a route that is not their id — `banquet-order` is served at
// `/banquet/Order`. So the judge opened 55 not-found screens and graded them: a 404
// renders no records and every 404 renders identical markup, which is `emptyState` on
// every page plus `repetition` on every page, 165 findings and a reported score of 80
// that described the product's error page rather than the product.
//
// Both halves are pinned below: the route comes from the View, and a page that reports
// itself as not-found or refused is reported rather than scored.

test('a not-found page is reported, never graded', () => {
  const lost = clone();
  lost.outcome = 'not-found';
  const result = score(lost);
  assert.equal(result.score, null, 'the app\'s 404 screen was scored as one of its pages');
  assert.equal(result.unmeasured, 'not-found');
  // Reported, not swallowed: a route the app does not serve is a defect, and an
  // unmeasured page that says nothing is how a dropped page reads as an absent one.
  assert.deepEqual(dimensionsOf(result), ['routing']);
  assert.equal(result.findings[0].severity, 'blocker');
});

test('a refused page is reported as access, not as an empty product page', () => {
  const denied = clone();
  denied.outcome = 'denied';
  const result = score(denied);
  assert.equal(result.score, null);
  assert.equal(result.unmeasured, 'access-denied');
  assert.deepEqual(dimensionsOf(result), ['routing']);
  assert.equal(result.findings[0].severity, 'major');
});

test('pages the product does not draw cannot vote on whether it repeats itself', () => {
  // Four identical not-found screens and one real page. The real page must not be told
  // that 4 of 5 views share its structure -- they share the 404's.
  const real = clone();
  const lost = () => Object.assign(clone(), { outcome: 'not-found' });
  const entries = [
    { viewId: 'real', viewport: 'desktop', viewType: 'EntityList', observation: real },
    ...['a', 'b', 'c', 'd'].map(id => ({
      viewId: id, viewport: 'desktop', viewType: 'EntityList', observation: lost(),
    })),
  ];
  const app = scoreApp(entries);
  assert.equal(app.score, 100, 'the 404 pages were charged to the one page that rendered');
  assert.ok(!app.findings.some(item => item.dimension === 'repetition'),
    'a signature shared only with not-found screens was reported as product repetition');
  // The denominator travels with the number: 100 over one of five pages is not the same
  // claim as 100 over five.
  assert.equal(app.measured, 1);
  assert.equal(app.expected, 5);
  assert.equal(app.unmeasured.length, 4);
});

test('routesFor takes each View\'s own route, not its id', async () => {
  const { mkdtemp, mkdir, writeFile } = await import('node:fs/promises');
  const { tmpdir } = await import('node:os');
  const root = await scratchDir('nocode-routes-');
  await mkdir(path.join(root, 'industry'), { recursive: true });
  await writeFile(path.join(root, 'industry/final-app-definition.json'), JSON.stringify({
    views: [
      { id: 'banquet-order', route: '/banquet/Order', type: 'EntityList' },
      { id: 'compiled-shape', path: '/report/reserve', archetype: 'EntityList' },
      { id: 'tenant-list', type: 'EntityList' },
    ],
  }));
  const { routesFor } = await import('../scripts/visual-judge.mjs');
  assert.deepEqual(await routesFor(root), [
    { viewId: 'banquet-order', route: '/banquet/Order', viewType: 'EntityList', systemResource: null },
    { viewId: 'compiled-shape', route: '/report/reserve', viewType: 'EntityList', systemResource: null },
    // Only when the View states no route of its own does the id stand in for one.
    { viewId: 'tenant-list', route: '/tenant-list', viewType: 'EntityList', systemResource: null },
  ]);
});

// --- the call to action is a page-level question ----------------------------------
//
// `actionable` used to read every control on the page, including the 编辑 / 启用 / 删除 on
// each row. So a surface whose only verbs are per-record was told it had no primary action
// — measured on four delivered `ChartView` pages: every action-bearing control sat inside
// `[data-record-id]`, page-level ones numbered zero, and the fix the finding advised
// (filling one) is the `competing primaries` finding on the next branch.

test('row verbs do not oblige the page to rank one of them', () => {
  const rows = clone();
  // One page-level control, unfilled and with no action, plus five row-level verbs.
  rows.controls = [
    { text: '导出 CSV', action: null, inNav: false, inRecord: false, filled: false, backgroundDistance: 0, area: 2000 },
    ...['启用', '停用', '归档', '编辑', '删除'].map(text => ({
      text, action: 'update', inNav: false, inRecord: true, filled: false, backgroundDistance: 0, area: 1200,
    })),
  ];
  assert.ok(!dimensionsOf(score(rows)).includes('cta'),
    'a page whose only verbs are per-row was asked for a page-level primary it has no verb for');
});

test('a page-level verb with nothing filled is still caught', () => {
  const list = clone();
  // The case the check exists for: the entity's own 新建, page-level, drawn as an outline.
  list.controls = [
    { text: '新建', action: 'create', inNav: false, inRecord: false, filled: false, backgroundDistance: 0, area: 2000 },
    { text: '编辑', action: 'update', inNav: false, inRecord: true, filled: false, backgroundDistance: 0, area: 1200 },
  ];
  assert.deepEqual(dimensionsOf(score(list)), ['cta'],
    'an outline-only list still has to be told its main verb is not ranked');
});

// What the judge prints, against what it writes.
//
// A tool result stays in the context of every turn after it. Measured across eight
// delivered runs: 27 `judge` invocations averaging 19,946 bytes, 538KB in total, against
// 143KB for 34 `verify`s — the largest single result this flow prints. 58% of it is
// `views`, and most of that is either repeated in `findings` or the raw numbers behind a
// score nothing scored against.
test('the printed verdict drops what the reader has already been told, and nothing else', async () => {
  const { trimForPrinting } = await import('../scripts/visual-judge.mjs');
  const verdict = {
    status: 'ok',
    score: 79,
    reportPath: '/tmp/app/.manus/visual-judge.json',
    findings: [{ dimension: 'whitespace', severity: 'blocker', viewId: 'orders', viewport: 'desktop' }],
    views: [
      { viewId: 'orders', viewport: 'desktop', score: 65, findings: [{ dimension: 'whitespace' }], metrics: { fill: { fill: 0.35 } } },
      { viewId: 'orders', viewport: 'mobile', score: 100, findings: [], metrics: { fill: { fill: 0.98 } } },
    ],
  };
  const printed = trimForPrinting(verdict);
  // Every view still appears with its score: the coverage claim is the thing a trim must
  // never quietly narrow.
  assert.equal(printed.views.length, 2);
  assert.deepEqual(printed.views.map(view => view.score), [65, 100]);
  // The numbers ride along where something scored against them, and not where nothing did.
  assert.ok(printed.views[0].metrics);
  assert.equal(printed.views[1].metrics, undefined);
  // The per-view findings array is gone from both — `findings` above carries the same
  // entries keyed by viewId + viewport.
  for (const view of printed.views) assert.equal(view.findings, undefined);
  // The rest of the document is untouched, and the reader is told where the full metrics are.
  assert.equal(printed.score, 79);
  assert.deepEqual(printed.findings, verdict.findings);
  assert.match(printed.viewsNote, /reportPath/u);
  // And the verdict itself is not mutated: `writeReport` runs on it first, and a trim that
  // reached back into the object would empty the file it had just written.
  assert.ok(verdict.views[1].metrics);
  assert.equal(verdict.views[0].findings.length, 1);
});

test('a blocked run with no reportPath is trimmed without promising one', async () => {
  const { trimForPrinting } = await import('../scripts/visual-judge.mjs');
  const printed = trimForPrinting({ status: 'blocked', views: [], findings: [] });
  assert.equal(printed.viewsNote, undefined);
  // And a verdict with no `views` at all passes through as itself rather than throwing.
  assert.deepEqual(trimForPrinting({ status: 'blocked' }), { status: 'blocked' });
});
