#!/usr/bin/env node
// The hard pass rubric: one verdict over four dimensions — time, build, business
// behaviour, visual evidence — computed from artefacts on disk, never from a
// narration of what a run "seemed to do".
//
// The rule the whole file is built around: **every dimension needs positive
// evidence to pass.** A missing artefact is `blocked`, not `pass`. This is not
// pedantry; it is the one mistake this benchmark has already made. `forge verify
// --force-browser` returns `{"status":"ok","results":[]}` when it reuses recorded
// static gates, and an earlier reader of that shape reported `ok` for a run whose
// own observation file said `failed` with 147 routeStateFailures. Absence of
// findings is not evidence of absence, and a gate that reads one as the other
// certifies what it never checked.
//
// The four dimensions are not interchangeable, and the toc-oos run is why they are
// all four here rather than one composite score. That app:
//
//   TIME      33s of a 600s budget            → pass
//   BUILD     every applicable static gate green → pass
//   VISUAL    no overflow, no broken images, no console errors → would have passed
//   BEHAVIOUR 4 identityFailures + 10 routeStateFailures → fail
//
// Three dimensions green and a product an operator cannot use. Collapsing these into
// an average would have shipped it at 75%.
//
// Usage:
//   node bench/rubric.mjs --run /tmp/dajgo-bench/<label> [--shots DIR] [--budget-ms 600000]
//
// Reads: <run>/bench.json, <run>/app/generated-app/.manus/browser-observation.json,
// and <shots>/shots.json (defaults to <run>/shots).
import { readFile, writeFile } from 'node:fs/promises';
import path from 'node:path';
import process from 'node:process';
import { behaviourViewportCoverage } from './viewport-coverage.mjs';

const WIDTHS = [390, 768, 1440];
const DEFAULT_BUDGET_MS = 600_000;

function arg(flag, fallback = null) {
  const index = process.argv.indexOf(flag);
  return index === -1 ? fallback : process.argv[index + 1];
}

async function readJson(file) {
  try {
    return JSON.parse(await readFile(file, 'utf8'));
  } catch {
    return null;
  }
}

// Three outcomes, not two. `blocked` is what a dimension reports when the evidence it
// judges does not exist — distinct from `fail`, which means the evidence exists and is
// bad. Both stop a run from passing; only one of them is a defect in the product rather
// than in the measurement.
const PASS = 'pass';
const FAIL = 'fail';
const BLOCKED = 'blocked';

// --- TIME ------------------------------------------------------------------
// The user's outcome is stated in wall-clock: "under 10 minutes". So is this.
// `totalMs` is the harness's own hrtime span across the whole pipeline including the
// gaps between stages, because the gaps are inside the ten minutes too.
function timeDimension(run, budgetMs) {
  if (!run) return { status: BLOCKED, why: 'no bench.json — nothing was timed' };
  const failedStages = (run.stages ?? [])
    .filter(stage => stage.exit !== 0 && stage.name !== 'verify')
    .map(stage => `${stage.name}(exit ${stage.exit})`);
  const reasons = [];
  if (!(run.totalMs > 0)) reasons.push('bench.json records no totalMs');
  if (run.totalMs > budgetMs) {
    reasons.push(`${(run.totalMs / 1000).toFixed(1)}s over the ${(budgetMs / 1000).toFixed(0)}s budget`);
  }
  if (failedStages.length > 0) reasons.push(`stage failed: ${failedStages.join(', ')}`);
  // A pipeline that never reached a preview did not finish, whatever the clock says.
  if (!run.previewUrl) reasons.push('no preview URL: the pipeline never served the app');
  return {
    status: reasons.length === 0 ? PASS : FAIL,
    totalMs: run.totalMs ?? null,
    budgetMs,
    headroomMs: run.totalMs ? budgetMs - run.totalMs : null,
    slowestStage: (run.stages ?? []).reduce(
      (worst, stage) => (stage.ms > (worst?.ms ?? -1) ? stage : worst), null,
    )?.name ?? null,
    stages: (run.stages ?? []).map(stage => `${stage.name}=${(stage.ms / 1000).toFixed(1)}s`),
    reasons,
  };
}

// --- BUILD -----------------------------------------------------------------
// Typecheck, build, markers, imports, contract, inventory, routes, fixtures. The
// positive-evidence rule bites hardest here: an empty gate list is `blocked`, because
// that is exactly the shape a reused-static-gates run returns.
function buildDimension(run) {
  const verify = run?.verify;
  if (!verify) return { status: BLOCKED, why: 'the run recorded no verify verdict' };
  const gates = verify.gates ?? [];
  if (gates.length === 0) {
    return {
      status: BLOCKED,
      why: 'verify reported zero applicable gates. An empty gate list is the shape a '
        + 'reused-static-gates run returns; it is not a clean build.',
    };
  }
  const failed = gates.filter(gate => gate.status === 'fail').map(gate => gate.gate);
  const blocked = gates.filter(gate => gate.status === 'blocked').map(gate => gate.gate);
  const reasons = [];
  if (failed.length > 0) reasons.push(`failing gates: ${failed.join(', ')}`);
  if (blocked.length > 0) reasons.push(`blocked gates: ${blocked.join(', ')}`);
  if (verify.status !== 'ok' && reasons.length === 0) reasons.push(`verify status ${verify.status}`);
  return {
    status: reasons.length === 0 ? PASS : FAIL,
    gateCount: gates.length,
    gates: gates.map(gate => `${gate.gate}=${gate.status}`),
    reasons,
  };
}

// --- BEHAVIOUR -------------------------------------------------------------
// Whether the generated product does business. This is the dimension the other three
// cannot substitute for, and it is the only one that needs a browser.
//
// Judged from `.manus/browser-observation.json` directly rather than from the exit code
// or the gate list of the command that wrote it, for the reason at the top of this file.
// Receipts are checked as well as findings: an observation with zero findings *and* zero
// `verified*` counts means the pass walked no flows, which is not a green product.
//
// Receipts are also checked *per viewport*, which is the same rule one level down. run5-3
// exercised desktop (78 receipts, 12 findings) and never collected mobile at all — the
// collector skips mobile while desktop is red, by design. The rubric read that as a
// desktop verdict and said nothing about the missing half, while `visual` reported
// `widthsCovered: [390, 768, 1440]` from a screenshot run that had never opened forge's
// browser QA. Three screenshot widths are not two behaviour viewports; see
// bench/viewport-coverage.mjs.
const NOT_A_FINDING = /^(?:verified|primaryTaskFlows$|images$|viewport$|completed$|horizontalOverflow$|serverErrors$|consoleErrors$|stepTimingsMs$|scope)/u;

function behaviourDimension(observation, coverage = behaviourViewportCoverage(observation)) {
  if (!observation) {
    return {
      status: BLOCKED,
      why: 'no .manus/browser-observation.json. Nothing was exercised in a browser, so no '
        + 'business behaviour is evidenced — reported as blocked rather than pass on purpose.',
    };
  }
  const findings = {};
  const receipts = {};
  for (const viewport of ['desktop', 'mobile']) {
    const section = observation[viewport];
    if (!section || typeof section !== 'object') continue;
    for (const [key, value] of Object.entries(section)) {
      const count = Array.isArray(value) ? value.length : (typeof value === 'number' ? value : null);
      if (count === null || count === 0) continue;
      if (NOT_A_FINDING.test(key)) {
        if (/^verified/u.test(key)) {
          receipts[`${viewport}.${key}`] = Array.isArray(value) || typeof value === 'number'
            ? count : Object.keys(value).length;
        }
        continue;
      }
      findings[`${viewport}.${key}`] = count;
    }
    // `verifiedRoutePathsByView` is an object, not an array — counted by key.
    const routes = section.verifiedRoutePathsByView;
    if (routes && typeof routes === 'object') {
      receipts[`${viewport}.verifiedRoutePathsByView`] = Object.keys(routes).length;
    }
  }
  const reasons = [];
  if (observation.status !== 'passed') reasons.push(`observation status ${observation.status}`);
  const findingTotal = Object.values(findings).reduce((sum, n) => sum + n, 0);
  if (findingTotal > 0) reasons.push(`${findingTotal} finding(s): ${Object.keys(findings).join(', ')}`);
  const receiptTotal = Object.values(receipts).reduce((sum, n) => sum + n, 0);
  if (receiptTotal === 0) {
    return {
      status: BLOCKED,
      why: 'the observation carries no `verified*` receipts. A pass that walked no flow '
        + 'reports no findings for the same reason a pass that walked every flow cleanly '
        + 'does, and the two must not read alike.',
      findings,
      viewportCoverage: coverage,
    };
  }
  // An uncollected viewport is missing evidence, so it can never be a pass. Which
  // non-pass it is depends on what else the run found: with findings on the board there
  // is a real product defect to report and `fail` is the honest headline, with the gap
  // stated in `reasons` and machine-readable in `viewportCoverage.missing`. With no
  // findings, the gap *is* the whole story — and it is exactly the shape that used to
  // read `pass`, because the viewport that would have carried the findings never ran.
  if (!coverage.complete) {
    reasons.push(
      `no behaviour evidence for ${coverage.missing.join(', ')}: ${coverage.reasons.join('; ')}`,
    );
  }
  const status = reasons.length === 0
    ? PASS
    : (findingTotal === 0 && !coverage.complete ? BLOCKED : FAIL);
  return {
    status,
    observationStatus: observation.status ?? null,
    findings,
    receipts,
    // Which viewports were actually exercised, judged on their own receipts. A red
    // desktop skips mobile by design, so a clean-looking mobile section after a failed
    // desktop is absence, not evidence.
    viewportCoverage: coverage,
    collection: observation.collection ?? null,
    ...(coverage.repair.length > 0 ? { repair: coverage.repair } : {}),
    reasons,
  };
}

// --- VISUAL ----------------------------------------------------------------
// What a screenshot proves without a model looking at it. Four mechanical defects, each
// of which a picture shows and a static gate cannot, plus one coverage requirement: all
// three widths, or the dimension is blocked rather than passed on the widths it did get.
//
// That coverage requirement is about *pictures*, and this dimension says so in the name
// it reports it under. `bench/shots.mjs` drives its own browser and photographs 390/768/
// 1440; forge's browser QA drives a different one and audits desktop/mobile behaviour.
// run5-3 had all three pictures and one behaviour viewport, and the field this dimension
// used to emit was called `widthsCovered` — which reads, correctly for screenshots and
// falsely for anything else, as "the run covered these viewports". It is
// `screenshotWidths` now, and the behaviour viewports are carried alongside it as a
// cross-reference so a green `visual` can never stand in for a mobile pass that never
// ran. Blocking on that absence is the behaviour dimension's job, not this one's: a
// picture taken at 390 is real evidence about 390, just not about behaviour.
//
// `foldFill` is deliberately NOT a pass criterion. Measured on toc-oos: `/` scored 0.316
// at 1440 — a comfortable number — on a first screen forge's QA correctly failed for
// carrying no business surface, because area is painted by navigation and a stock
// photograph as readily as by records. `foldWork`/`foldProse` replace it as the
// criterion: forge's own `foldAudit` on forge's own `FOLD_WORK_SELECTOR`, run at each of
// the three widths this rubric names rather than only at the collector's 1280. foldFill
// stays in the report as detail.
//
// The prose floor travels with it. A help article or a story leads with reading rather
// than with records, and failing it for that would be failing it for being what it is.
function visualDimension(shots, coverage) {
  // Named for what it is: the viewports a *browser QA* pass exercised, reported here so
  // the two coverages sit side by side and cannot be read as one number.
  const behaviourViewports = {
    exercised: coverage?.covered ?? [],
    missing: coverage?.missing ?? [],
    note: 'screenshot widths are not behaviour viewports; see dimensions.behaviour',
  };
  if (!shots) {
    return {
      status: BLOCKED,
      why: 'no shots.json. No screenshots were taken, so there is no visual evidence — '
        + 'blocked rather than pass.',
      behaviourViewports,
    };
  }
  const routes = shots.routes ?? [];
  if (routes.length === 0) {
    return { status: BLOCKED, why: 'shots.json records no routes', behaviourViewports };
  }
  const covered = new Set(routes.filter(route => route.shot).map(route => route.width));
  const missing = WIDTHS.filter(width => !covered.has(width));
  if (missing.length > 0) {
    return {
      status: BLOCKED,
      why: `no screenshots at ${missing.join(', ')}. The rubric names 390/768/1440; a `
        + 'verdict over a subset is a verdict about a different question.',
      screenshotWidths: [...covered],
      behaviourViewports,
    };
  }
  const at = route => `${route.width}${route.route}`;
  const overflow = routes.filter(route => (route.overflowPx ?? 0) > 0).map(at);
  const broken = routes.filter(route => (route.brokenImages ?? 0) > 0).map(at);
  const errored = routes.filter(route => route.error).map(at);
  const consoleErrors = routes.filter(route => route.consoleErrors?.length > 0).map(at);
  // The mechanism, not a proxy for it. Only asserted where the collector recorded it at
  // all — a shots.json from before this measure existed reports `undefined`, and reading
  // that as `false` would fail every older run for a defect it never had.
  const measured = routes.filter(route => route.foldWork !== undefined);
  const noSurface = measured
    .filter(route => route.foldWork === false && (route.foldProse ?? 0) < (route.foldFloor ?? 240))
    .map(route => `${at(route)} (${route.foldProse ?? '?'} chars)`);
  const reasons = [];
  if (overflow.length > 0) reasons.push(`horizontal overflow: ${overflow.join(', ')}`);
  if (broken.length > 0) reasons.push(`broken images: ${broken.join(', ')}`);
  if (errored.length > 0) reasons.push(`route failed to load: ${errored.join(', ')}`);
  if (consoleErrors.length > 0) reasons.push(`console errors: ${consoleErrors.join(', ')}`);
  if (noSurface.length > 0) {
    reasons.push(`first screen carries no business surface and is not a reading page: ${noSurface.join(', ')}`);
  }
  if (measured.length === 0) {
    reasons.push('shots.json predates the fold-surface measure; rerun bench/shots.mjs');
  }
  const thin = routes
    .filter(route => route.foldFill !== undefined && route.foldFill < 0.12)
    .map(route => `${at(route)}=${route.foldFill}`);
  return {
    status: reasons.length === 0 ? PASS : (measured.length === 0 ? BLOCKED : FAIL),
    shots: routes.filter(route => route.shot).length,
    screenshotWidths: [...covered].sort((a, b) => a - b),
    behaviourViewports,
    // Reported, never judged. See the note above.
    thinFold: thin,
    reasons,
  };
}

async function main() {
  const runDir = path.resolve(arg('--run') ?? '');
  if (!runDir) {
    console.error('usage: node bench/rubric.mjs --run /tmp/dajgo-bench/<label> [--shots DIR] [--budget-ms N]');
    process.exit(2);
  }
  const budgetMs = Number(arg('--budget-ms') ?? DEFAULT_BUDGET_MS);
  const shotsDir = path.resolve(arg('--shots') ?? path.join(runDir, 'shots'));
  const run = await readJson(path.join(runDir, 'bench.json'));
  const appRoot = arg('--app') ?? path.join(runDir, 'app/generated-app');
  const observation = await readJson(path.join(appRoot, '.manus/browser-observation.json'));
  const shots = await readJson(path.join(shotsDir, 'shots.json'));

  // Computed once and read by both dimensions: behaviour blocks on it, visual reports it
  // beside its screenshot widths so the two coverages stay distinguishable in the artefact.
  const coverage = behaviourViewportCoverage(observation);
  const dimensions = {
    time: timeDimension(run, budgetMs),
    build: buildDimension(run),
    behaviour: behaviourDimension(observation, coverage),
    visual: visualDimension(shots, coverage),
  };
  // No weighting and no average. Four dimensions, all four required — the toc-oos run
  // is the argument: three green and a product nobody can operate.
  const failed = Object.entries(dimensions).filter(([, d]) => d.status === FAIL).map(([k]) => k);
  const blocked = Object.entries(dimensions).filter(([, d]) => d.status === BLOCKED).map(([k]) => k);
  const verdict = {
    schemaVersion: 1,
    label: run?.label ?? path.basename(runDir),
    run: runDir,
    budgetMs,
    status: failed.length > 0 ? FAIL : (blocked.length > 0 ? BLOCKED : PASS),
    failed,
    blocked,
    dimensions,
  };
  await writeFile(path.join(runDir, 'rubric.json'), `${JSON.stringify(verdict, null, 2)}\n`);
  console.log(JSON.stringify({
    label: verdict.label,
    status: verdict.status,
    time: `${dimensions.time.status}${dimensions.time.totalMs ? ` ${(dimensions.time.totalMs / 1000).toFixed(1)}s/${budgetMs / 1000}s` : ''}`,
    build: `${dimensions.build.status}${dimensions.build.gateCount ? ` ${dimensions.build.gateCount} gates` : ''}`,
    behaviour: `${dimensions.behaviour.status}${dimensions.behaviour.findings ? ` ${Object.values(dimensions.behaviour.findings).reduce((s, n) => s + n, 0)} findings` : ''}`,
    visual: `${dimensions.visual.status}${dimensions.visual.shots ? ` ${dimensions.visual.shots} shots` : ''}`,
    reasons: Object.entries(dimensions)
      .flatMap(([name, d]) => (d.reasons ?? (d.why ? [d.why] : [])).map(r => `${name}: ${r}`)),
    out: path.join(runDir, 'rubric.json'),
  }, null, 2));
  process.exit(verdict.status === PASS ? 0 : 1);
}

main().catch(error => {
  console.error(String(error?.stack ?? error));
  process.exit(2);
});
