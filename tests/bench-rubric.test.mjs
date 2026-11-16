// The rubric's own contract: what it must refuse to call a pass.
//
// These are not tests of a formula. Each one pins a specific way a benchmark can
// certify something it never checked, and every one of them is a shape this
// repository has actually produced:
//
//   - `forge verify --force-browser` returning `{"status":"ok","results":[]}` while
//     the observation it just wrote says `failed`.
//   - a screenshot run whose `foldFill` was comfortable on a page forge's browser QA
//     failed for carrying no business surface.
//   - a run with no browser pass at all, whose three remaining dimensions are green.
//   - a run whose desktop pass failed, so mobile was never collected, reporting `pass`
//     on every dimension because the screenshot run had photographed all three widths.
//
// The rubric is invoked as a subprocess against fixture directories rather than by
// importing its functions, because the thing under test is the *verdict a caller
// gets*, exit code included — which is what `bench/run.mjs` and a CI job read.
import assert from 'node:assert/strict';
import { spawnSync } from 'node:child_process';
import { mkdtempSync, mkdirSync, writeFileSync, readFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import path from 'node:path';
import test from 'node:test';
import { fileURLToPath } from 'node:url';

const REPO = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..');
const RUBRIC = path.join(REPO, 'bench/rubric.mjs');

// A run whose every dimension is green, so each test can spoil exactly one thing and
// attribute the verdict to that.
function greenRun() {
  return {
    schemaVersion: 1,
    label: 'fixture',
    totalMs: 120_000,
    previewUrl: 'http://127.0.0.1:4000',
    stages: [
      { name: 'brief', ms: 1000, exit: 0 },
      { name: 'scaffold', ms: 30_000, exit: 0 },
      { name: 'verify', ms: 16_000, exit: 1 },
      { name: 'preview', ms: 9000, exit: 0 },
    ],
    verify: {
      status: 'ok',
      gates: [{ gate: 'typecheck', status: 'pass' }, { gate: 'build', status: 'pass' }],
    },
  };
}

// Both viewports, because a browser pass that exercised one of them is not a green run —
// and a fixture this file calls green while carrying only `desktop` is the very shape
// these tests exist to refuse. The collector writes both sections on every round.
function greenObservation() {
  const viewport = () => ({
    completed: true,
    verifiedNavigationViewIds: 10,
    verifiedBusinessActionTargets: 28,
    verifiedRoutePathsByView: { home: '/' },
    identityFailures: 0,
    routeStateFailures: 0,
  });
  return { status: 'passed', desktop: viewport(), mobile: viewport() };
}

// The stub `browser-qa-collector.mjs` writes when desktop failed and mobile was skipped,
// copied from run5-3's observation. Everything in it is empty or false.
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

function greenShots() {
  const widths = [390, 768, 1440];
  return {
    schemaVersion: 1,
    routes: widths.map(width => ({
      route: '/', width, overflowPx: 0, brokenImages: 0, foldFill: 0.3,
      foldWork: true, foldProse: 900, foldFloor: 240, shot: `/tmp/${width}.png`,
    })),
  };
}

function scenario({ run = greenRun(), observation = greenObservation(), shots = greenShots() } = {}) {
  const dir = mkdtempSync(path.join(tmpdir(), 'rubric-'));
  if (run) writeFileSync(path.join(dir, 'bench.json'), JSON.stringify(run));
  if (observation) {
    mkdirSync(path.join(dir, 'app/generated-app/.manus'), { recursive: true });
    writeFileSync(
      path.join(dir, 'app/generated-app/.manus/browser-observation.json'),
      JSON.stringify(observation),
    );
  }
  if (shots) {
    mkdirSync(path.join(dir, 'shots'), { recursive: true });
    writeFileSync(path.join(dir, 'shots/shots.json'), JSON.stringify(shots));
  }
  const result = spawnSync(process.execPath, [RUBRIC, '--run', dir], { encoding: 'utf8' });
  return {
    dir,
    exit: result.status,
    summary: JSON.parse(result.stdout),
    verdict: JSON.parse(readFileSync(path.join(dir, 'rubric.json'), 'utf8')),
  };
}

test('a run green on all four dimensions passes and exits 0', () => {
  const { exit, summary, verdict } = scenario();
  assert.equal(summary.status, 'pass');
  assert.equal(exit, 0);
  for (const [name, dimension] of Object.entries(verdict.dimensions)) {
    assert.equal(dimension.status, 'pass', `${name} should be pass`);
  }
});

test('a missing browser observation is blocked, never pass', () => {
  const { exit, summary, verdict } = scenario({ observation: null });
  assert.equal(verdict.dimensions.behaviour.status, 'blocked');
  assert.equal(summary.status, 'blocked');
  assert.notEqual(exit, 0);
  // The other three stay green — the point is that three green dimensions do not
  // promote a missing fourth.
  assert.equal(verdict.dimensions.time.status, 'pass');
  assert.equal(verdict.dimensions.build.status, 'pass');
  assert.equal(verdict.dimensions.visual.status, 'pass');
});

test('an empty gate list is blocked, not a clean build', () => {
  // The measured shape: `--force-browser` reuses recorded static gates and returns
  // `{"status":"ok","results":[]}`. Reading `status` alone reports a green build for a
  // run that reported no gate at all.
  const run = greenRun();
  run.verify = { status: 'ok', gates: [] };
  const { verdict } = scenario({ run });
  assert.equal(verdict.dimensions.build.status, 'blocked');
  assert.match(verdict.dimensions.build.why, /reused-static-gates/u);
});

test('an observation with findings fails behaviour even when its own status is absent', () => {
  const observation = greenObservation();
  delete observation.status;
  observation.desktop.routeStateFailures = ['a', 'b', 'c'];
  const { verdict } = scenario({ observation });
  assert.equal(verdict.dimensions.behaviour.status, 'fail');
  assert.equal(verdict.dimensions.behaviour.findings['desktop.routeStateFailures'], 3);
});

test('an observation with no verified receipts is blocked, not pass', () => {
  // A pass that walked no flow reports no findings for the same reason a pass that
  // walked every flow cleanly does. The two must not read alike.
  const { verdict } = scenario({
    observation: { status: 'passed', desktop: { completed: true } },
  });
  assert.equal(verdict.dimensions.behaviour.status, 'blocked');
  assert.match(verdict.dimensions.behaviour.why, /walked no flow/u);
});

test('a first screen with no business surface fails visual whatever its foldFill', () => {
  // Measured on toc-oos: `/` scored foldFill 0.316 at 1440 — a comfortable number — on a
  // page forge's browser QA failed for carrying no business surface. The area was
  // painted by an 18-item navigation, a display title and one stock photograph.
  const shots = greenShots();
  for (const route of shots.routes) {
    route.foldWork = false;
    route.foldProse = 108;
    route.foldFill = 0.316;
  }
  const { verdict } = scenario({ shots });
  assert.equal(verdict.dimensions.visual.status, 'fail');
  assert.match(verdict.dimensions.visual.reasons.join(' '), /no business surface/u);
});

test('a reading page with no records clears the fold on prose alone', () => {
  // A help article or a story leads with reading rather than with records. Failing it
  // for that would be failing it for being what it is — forge's own `foldFailure` says
  // the same in `proseCharacters >= FOLD_PROSE_FLOOR`.
  const shots = greenShots();
  for (const route of shots.routes) {
    route.foldWork = false;
    route.foldProse = 640;
  }
  const { verdict } = scenario({ shots });
  assert.equal(verdict.dimensions.visual.status, 'pass');
});

test('an explicit empty state is a business surface, not an absence of one', () => {
  // `/order-processing` renders 「还没有订单」 above the fold and scores foldFill 0.097.
  // It has answered the question its title asks; a marketing hero has not.
  // `data-empty-state` is in forge's own FOLD_WORK_SELECTOR, so `hasWork` is true here.
  const shots = greenShots();
  for (const route of shots.routes) {
    route.foldWork = true;
    route.foldProse = 60;
    route.foldFill = 0.097;
  }
  const { verdict } = scenario({ shots });
  assert.equal(verdict.dimensions.visual.status, 'pass');
  // Still reported, because a thin fold is worth seeing even when it is not a failure.
  assert.ok(verdict.dimensions.visual.thinFold.length > 0);
});

test('screenshots at fewer than the three named widths are blocked', () => {
  const shots = greenShots();
  shots.routes = shots.routes.filter(route => route.width !== 768);
  const { verdict } = scenario({ shots });
  assert.equal(verdict.dimensions.visual.status, 'blocked');
  assert.match(verdict.dimensions.visual.why, /768/u);
});

test('a shots.json from before the fold-surface measure is blocked, not passed', () => {
  const shots = greenShots();
  for (const route of shots.routes) {
    delete route.foldWork;
    delete route.foldProse;
    delete route.foldFloor;
  }
  const { verdict } = scenario({ shots });
  assert.equal(verdict.dimensions.visual.status, 'blocked');
});

test('over budget fails time; a failing verify exit does not', () => {
  const run = greenRun();
  run.totalMs = 601_000;
  const { verdict } = scenario({ run });
  assert.equal(verdict.dimensions.time.status, 'fail');
  assert.match(verdict.dimensions.time.reasons.join(' '), /over the 600s budget/u);
  // `verify` exits non-zero whenever it reports findings. That is the behaviour
  // dimension's business, and counting it twice would make one defect fail two.
  assert.ok(!verdict.dimensions.time.reasons.some(reason => reason.includes('verify')));
});

test('a pipeline that never served a preview fails time whatever the clock says', () => {
  const run = greenRun();
  delete run.previewUrl;
  const { verdict } = scenario({ run });
  assert.equal(verdict.dimensions.time.status, 'fail');
  assert.match(verdict.dimensions.time.reasons.join(' '), /never served/u);
});

test('the verdict is not an average: one failed dimension fails the run', () => {
  const observation = greenObservation();
  observation.status = 'failed';
  observation.desktop.identityFailures = ['x'];
  const { summary, verdict } = scenario({ observation });
  assert.equal(summary.status, 'fail');
  assert.deepEqual(verdict.failed, ['behaviour']);
  assert.equal(verdict.dimensions.time.status, 'pass');
  assert.equal(verdict.dimensions.build.status, 'pass');
  assert.equal(verdict.dimensions.visual.status, 'pass');
});

test('a run whose mobile viewport was never collected is blocked, not pass', () => {
  // run5-3, reduced: desktop clean, mobile a `pending-desktop-pass` stub, screenshots at
  // all three widths. Measured against dc302cb this fixture returned `status: pass`,
  // exit 0, `behaviour: pass 0 findings` — a green verdict over a viewport nothing
  // opened. The stub reports no findings for the same reason a clean pass does.
  const observation = greenObservation();
  observation.mobile = pendingMobile();
  const { exit, summary, verdict } = scenario({ observation });
  assert.equal(verdict.dimensions.behaviour.status, 'blocked');
  assert.equal(summary.status, 'blocked');
  assert.notEqual(exit, 0);
  assert.deepEqual(verdict.dimensions.behaviour.viewportCoverage.missing, ['mobile']);
  assert.match(verdict.dimensions.behaviour.reasons.join(' '), /no behaviour evidence for mobile/u);
  // Blocked evidence has to carry what would unblock it.
  assert.ok(verdict.dimensions.behaviour.repair.length > 0);
  assert.match(verdict.dimensions.behaviour.repair.join(' '), /rerun the browser pass/u);
});

test('three screenshot widths do not stand in for a mobile pass that never ran', () => {
  // The other half of the same defect. `visual` still passes — a picture taken at 390 is
  // real evidence about 390 — but it may not be readable as viewport coverage, so it
  // reports its widths under a name that says screenshots and carries the behaviour
  // viewports beside them.
  const observation = greenObservation();
  observation.mobile = pendingMobile();
  const { verdict } = scenario({ observation });
  const visual = verdict.dimensions.visual;
  assert.equal(visual.status, 'pass');
  assert.deepEqual(visual.screenshotWidths, [390, 768, 1440]);
  assert.equal(visual.widthsCovered, undefined, 'the name that conflated the two is gone');
  assert.deepEqual(visual.behaviourViewports.exercised, ['desktop']);
  assert.deepEqual(visual.behaviourViewports.missing, ['mobile']);
  // And the run does not pass on the strength of it.
  assert.equal(verdict.status, 'blocked');
  assert.deepEqual(verdict.blocked, ['behaviour']);
});

test('a full pass over both viewports is coverage, and passes', () => {
  // The positive that gives the two tests above their meaning: the same fixture with a
  // real mobile section is green, so the block above is attributable to the absence and
  // not to the rule refusing everything.
  const { exit, summary, verdict } = scenario();
  assert.equal(summary.status, 'pass');
  assert.equal(exit, 0);
  assert.equal(verdict.dimensions.behaviour.status, 'pass');
  assert.equal(verdict.dimensions.behaviour.viewportCoverage.complete, true);
  assert.deepEqual(verdict.dimensions.behaviour.viewportCoverage.covered, ['desktop', 'mobile']);
  assert.deepEqual(verdict.dimensions.visual.behaviourViewports.missing, []);
  assert.equal(verdict.dimensions.behaviour.repair, undefined);
});

test('desktop findings keep the fail headline, and still record the missing viewport', () => {
  // run5-3 as it actually was: 12 desktop findings *and* an uncollected mobile. The
  // findings are a real product defect, so `fail` is the honest status — but the gap
  // cannot vanish behind it, because the next reader is the one who decides whether the
  // rerun is needed.
  const observation = greenObservation();
  observation.status = 'failed';
  observation.desktop.routeStateFailures = ['a', 'b'];
  observation.mobile = pendingMobile();
  const { verdict } = scenario({ observation });
  assert.equal(verdict.dimensions.behaviour.status, 'fail');
  assert.deepEqual(verdict.dimensions.behaviour.viewportCoverage.missing, ['mobile']);
  assert.match(verdict.dimensions.behaviour.reasons.join(' '), /no behaviour evidence for mobile/u);
  assert.ok(verdict.dimensions.behaviour.repair.length > 0);
});

test('a user-deferred mobile passes on desktop alone', () => {
  // The sanctioned exception, and the reason the rule is coverage rather than a headcount:
  // a person decided this product does not need a mobile audit, with a concrete reason.
  const observation = greenObservation();
  observation.mobile = {
    scopeStatus: 'user-deferred',
    scopeReason: 'internal settlement console, desktop only by contract',
    completed: false,
  };
  const { exit, verdict } = scenario({ observation });
  assert.equal(verdict.dimensions.behaviour.status, 'pass');
  assert.deepEqual(verdict.dimensions.behaviour.viewportCoverage.deferred, ['mobile']);
  assert.equal(exit, 0);
});
