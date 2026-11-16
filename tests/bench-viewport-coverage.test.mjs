// The behaviour-viewport coverage decision, tested on its own because the rubric's
// verdict is not the place to discover that a viewport was never looked at.
//
// The shape that motivated it is run5-3 (`lane-prd-3-tob-content-studio`, 2026-08-28):
// desktop collected with 78 receipts and 12 findings, mobile a `pending-desktop-pass`
// stub with none — and a screenshot run that had photographed 390, 768 and 1440. Three
// widths of pictures, one viewport of behaviour, one verdict that said neither.
import assert from 'node:assert/strict';
import test from 'node:test';
import {
  BEHAVIOUR_VIEWPORTS,
  behaviourViewportCoverage,
  viewportReceiptTotal,
} from '../bench/viewport-coverage.mjs';

// A viewport section as the collector writes one when it actually walked the app.
function collected(extra = {}) {
  return {
    completed: true,
    verifiedNavigationViewIds: ['a', 'b'],
    verifiedRoutePathsByView: { home: '/', list: '/list' },
    verifiedBusinessActionTargets: 6,
    identityFailures: [],
    ...extra,
  };
}

// The stub `browser-qa-collector.mjs` writes when desktop failed and mobile was skipped.
// Copied from the run5-3 observation rather than invented.
function pendingMobile() {
  return {
    scopeStatus: 'pending-desktop-pass',
    scopeReason: 'desktop failed on this round; mobile is collected once desktop is clean',
    completed: false,
    serverErrors: [],
    consoleErrors: [],
    horizontalOverflow: false,
    images: [],
  };
}

test('both viewports collected is complete coverage', () => {
  const coverage = behaviourViewportCoverage({ desktop: collected(), mobile: collected() });
  assert.equal(coverage.complete, true);
  assert.deepEqual(coverage.covered, ['desktop', 'mobile']);
  assert.deepEqual(coverage.missing, []);
  assert.deepEqual(coverage.repair, []);
});

test('a pending mobile stub is missing coverage, not clean coverage', () => {
  // The negative of the test above, and the run5-3 shape exactly. Every field the stub
  // carries is empty or false, so a reader that counts findings sees a spotless viewport.
  const coverage = behaviourViewportCoverage({ desktop: collected(), mobile: pendingMobile() });
  assert.equal(coverage.complete, false);
  assert.deepEqual(coverage.covered, ['desktop']);
  assert.deepEqual(coverage.missing, ['mobile']);
  assert.equal(coverage.viewports.mobile.state, 'pending');
  assert.equal(coverage.viewports.mobile.receipts, 0);
  // Missing evidence has to say what would fix it.
  assert.equal(coverage.repair.length, 1);
  assert.match(coverage.repair[0], /rerun the browser pass/u);
});

test('an absent viewport section is missing coverage', () => {
  const coverage = behaviourViewportCoverage({ desktop: collected() });
  assert.deepEqual(coverage.missing, ['mobile']);
  assert.equal(coverage.viewports.mobile.state, 'absent');
  assert.match(coverage.viewports.mobile.why, /no `mobile` section/u);
});

test('no observation at all leaves both viewports uncovered', () => {
  const coverage = behaviourViewportCoverage(null);
  assert.deepEqual(coverage.missing, BEHAVIOUR_VIEWPORTS);
  assert.equal(coverage.complete, false);
});

test('a viewport that completed but walked no flow is not coverage', () => {
  // The per-viewport form of the rule the rubric already applies globally: a pass that
  // walked nothing reports the same empty findings as a pass that walked everything.
  const coverage = behaviourViewportCoverage({
    desktop: collected(),
    mobile: { completed: true, serverErrors: [], consoleErrors: [] },
  });
  assert.deepEqual(coverage.missing, ['mobile']);
  assert.equal(coverage.viewports.mobile.state, 'empty');
  assert.match(coverage.repair.join(' '), /walked no flow|flows to walk/u);
});

test('a user-deferred mobile is excluded, not counted as missing', () => {
  // `viewportDeferred` is the collector's own sanctioned exception: a person decided this
  // product does not need a mobile audit. It requires both the status and a concrete
  // reason, so a round that merely skipped for speed cannot claim it.
  const coverage = behaviourViewportCoverage({
    desktop: collected(),
    mobile: { scopeStatus: 'user-deferred', scopeReason: 'internal back-office, desktop only', completed: false },
  });
  assert.equal(coverage.complete, true);
  assert.deepEqual(coverage.missing, []);
  assert.deepEqual(coverage.deferred, ['mobile']);
});

test('a bare scopeStatus without a concrete reason does not buy an exclusion', () => {
  const coverage = behaviourViewportCoverage({
    desktop: collected(),
    mobile: { scopeStatus: 'user-deferred', scopeReason: 'nope', completed: false },
  });
  assert.deepEqual(coverage.missing, ['mobile']);
});

test('desktop can never be deferred', () => {
  // `viewportDeferred` returns false for desktop whatever it is asked; the coverage
  // decision must inherit that rather than re-deciding it.
  const coverage = behaviourViewportCoverage({
    desktop: { scopeStatus: 'user-deferred', scopeReason: 'we only care about phones', completed: false },
    mobile: collected(),
  });
  assert.deepEqual(coverage.missing, ['desktop']);
});

test('a scoped incremental mobile is partial coverage, not coverage', () => {
  // `completed: true` *and* `pending-desktop-pass`: the round did collect mobile, over
  // only the routes desktop reran. The collector marks it so the observation can never
  // be released on it.
  const coverage = behaviourViewportCoverage({
    desktop: collected(),
    mobile: collected({
      scopeStatus: 'pending-desktop-pass',
      scopeReason: 'collected over the 2 route(s) this round reran; the rest of mobile is collected later',
    }),
  });
  assert.deepEqual(coverage.missing, ['mobile']);
  assert.equal(coverage.viewports.mobile.state, 'partial');
});

test('an unexplained incomplete viewport is missing coverage', () => {
  const coverage = behaviourViewportCoverage({
    desktop: collected(),
    mobile: { completed: false, serverErrors: ['500 / -- boom'] },
  });
  assert.deepEqual(coverage.missing, ['mobile']);
  assert.equal(coverage.viewports.mobile.state, 'incomplete');
});

test('receipts count arrays, objects and numbers, and nothing else', () => {
  // `verifiedRoutePathsByView` is an object; `verifiedBusinessActionTargets` is sometimes
  // a number and sometimes an array. Miscounting any of them turns coverage into noise.
  assert.equal(viewportReceiptTotal({
    verifiedNavigationViewIds: ['a', 'b', 'c'],
    verifiedRoutePathsByView: { a: '/a', b: '/b' },
    verifiedBusinessActionTargets: 4,
    identityFailures: ['not a receipt'],
    completed: true,
  }), 9);
  assert.equal(viewportReceiptTotal(null), 0);
  assert.equal(viewportReceiptTotal({ identityFailures: ['x'] }), 0);
});
