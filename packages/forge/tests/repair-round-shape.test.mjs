import assert from 'node:assert/strict';
import test from 'node:test';
import { mkdtemp } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import path from 'node:path';

import { STALL_LIMIT, failureShape, recordRound } from '../scripts/repair.mjs';
import { omitRepeatedAdvice, unchangedSummary } from '../scripts/stages.mjs';

const root = () => mkdtemp(path.join(tmpdir(), 'forge-rounds-'));

// The stall check compares rounds by their exact bytes, which is right about what it
// measures and wrong about what a round is. Three things move under an edit that fixed
// nothing: the `@ path:line:col` a finding now carries shifts whenever any line above
// the control changes, a Playwright call log differs on every run, and the
// `QA-<Entity>-<epoch>` sentinels the create probe writes are new every pass.
test('the same claim in different bytes has one shape', () => {
  assert.equal(
    failureShape('desktop unverified route business action: restaurant-hub:update:编辑 @ ops.tsx:412:9'),
    failureShape('desktop unverified route business action: restaurant-hub:update:编辑 @ ops.tsx:588:13'),
  );
  assert.equal(
    failureShape('desktop route state failure: locator.click: Timeout\nCall log:\n  - waiting for x'),
    'desktop route state failure: locator.click: Timeout',
  );
  assert.equal(
    failureShape('desktop identity switching failure: QA-Reservation-1787336105902 above the ledger'),
    failureShape('desktop identity switching failure: QA-Reservation-1787336999111 above the ledger'),
  );
  // Two genuinely different controls keep two shapes: closing one of them is progress.
  assert.notEqual(
    failureShape('desktop unverified business action: 编辑'),
    failureShape('desktop unverified business action: 保存'),
  );
});

// A run that nudged one attribute got a fresh fingerprint, `repeated` reset to 1, and
// the stop never armed. Measured: 100 minutes, 25 browser passes, one `stalled` verdict.
test('rounds that only reword the same failures are counted as repeats', async () => {
  const appRoot = await root();
  const round = at => recordRound(
    appRoot,
    [`desktop unverified route business action: restaurant-hub:update:编辑 @ ops.tsx:${at}:9`],
    at,
  );

  assert.equal((await round(1000)).repeatedShape, 1);
  const second = await round(2000);
  assert.equal(second.repeated, 1, 'the bytes moved, so the exact-match counter cannot see it');
  assert.equal(second.repeatedShape, 2);
  const third = await round(3000);
  assert.ok(third.repeatedShape > STALL_LIMIT, 'which is where the stop arms');
  // The count never fell, so nothing was closed while the wording churned.
  assert.ok(third.withoutProgress >= STALL_LIMIT);
});

// The counter must not fire on a run that is finishing its job. Closing one failure per
// round holds the shapes of the survivors steady, and that is convergence, not a stall.
test('a falling failure count is never a stall however steady the shapes', async () => {
  const appRoot = await root();
  const failures = [
    'desktop form projection failure: order-kanban:missing update form',
    'desktop form projection failure: restaurant-hub:missing update entry',
    'desktop form projection failure: store-management:missing update form',
  ];
  await recordRound(appRoot, failures, 1000);
  await recordRound(appRoot, failures.slice(1), 2000);
  const third = await recordRound(appRoot, failures.slice(2), 3000);
  assert.equal(third.withoutProgress, 0, 'the count reached a new low on every round');
});

// A ledger written before shapes existed holds `undefined`, and two of those are not a
// match: an older run's rounds must not read as a stall the moment this ships.
test('rounds recorded before shapes existed do not count as repeats', async () => {
  const appRoot = await root();
  const { mkdir, writeFile } = await import('node:fs/promises');
  await mkdir(path.join(appRoot, '.manus'), { recursive: true });
  await writeFile(
    path.join(appRoot, '.manus/forge-repair-rounds.json'),
    JSON.stringify({
      schemaVersion: 1,
      rounds: [
        { digest: 'aaa', observedAt: 1, problems: 1, messages: ['old'] },
        { digest: 'bbb', observedAt: 2, problems: 1, messages: ['older'] },
      ],
    }),
  );
  assert.equal((await recordRound(appRoot, ['desktop something new'], 3000)).repeatedShape, 1);
});

// An 18-gate app reported every unchanged gate twice: a `{gate, status, unchanged}`
// stub and the same name again in `unchangedSinceLastRun`. The status is the one thing
// the name list did not carry, so it carries it now and the stubs go.
test('unchanged gates collapse to one line that keeps their status', () => {
  const { results, unchanged } = unchangedSummary([
    { gate: 'typecheck', status: 'pass', unchanged: true },
    { gate: 'build', status: 'pass', unchanged: true },
    { gate: 'routes', status: 'warn', unchanged: true },
    { gate: 'projection', status: 'fail', detail: 'the thing to fix' },
  ]);
  assert.deepEqual(results, [{ gate: 'projection', status: 'fail', detail: 'the thing to fix' }]);
  assert.equal(unchanged, '3 gate(s) unchanged since the last run — pass: typecheck, build; warn: routes');
});

test('a run with nothing collapsed is left exactly as it was', () => {
  const results = [{ gate: 'projection', status: 'fail' }];
  assert.deepEqual(unchangedSummary(results), { results, unchanged: null });
});

// `problemRepairs`, the screenshots note and the mobile-deferral note are 2-3KB of
// standing prose, byte-identical every round, read 36 times across one two-app run.
test('standing advice is said once and the actionable half always stays', () => {
  const findings = {
    problems: ['desktop unverified business action: 开始制作'],
    problemRepairs: [{ code: 'unverifiedBusinessActionTargets', repair: 'long paragraph' }],
    screenshots: { files: ['.manus/desktop.png'], why: 'long', notInsteadOfThis: 'longer' },
    viewports: 'desktop only — mobile is collected on the round desktop comes back clean',
  };

  const first = omitRepeatedAdvice(findings, []);
  assert.deepEqual(first.findings.problemRepairs, findings.problemRepairs);
  assert.equal(first.findings.screenshots.why, 'long');
  assert.ok(first.findings.viewports);

  const second = omitRepeatedAdvice(findings, first.said);
  assert.equal('problemRepairs' in second.findings, false);
  assert.equal('viewports' in second.findings, false);
  assert.deepEqual(second.findings.screenshots, { files: ['.manus/desktop.png'] });
  assert.deepEqual(second.findings.problems, findings.problems, 'the findings themselves never shrink');
});

// Keyed, not counted: a code first seen on round nine is still explained in full.
test('a code appearing for the first time late is still explained', () => {
  const said = omitRepeatedAdvice(
    { problemRepairs: [{ code: 'unverifiedBusinessActionTargets', repair: 'a' }] },
    [],
  ).said;
  const later = omitRepeatedAdvice({
    problemRepairs: [
      { code: 'unverifiedBusinessActionTargets', repair: 'a' },
      { code: 'formProjectionFailures', repair: 'b' },
    ],
  }, said);
  assert.deepEqual(later.findings.problemRepairs, [{ code: 'formProjectionFailures', repair: 'b' }]);
});

test('a collector that died carries no advice to suppress', () => {
  const raw = { raw: 'Error: boom' };
  assert.deepEqual(omitRepeatedAdvice(raw, ['screenshots']).findings, raw);
});

// `forge repair` is the only step that groups failures by the file that has to change,
// it opens no browser, and the recorded runs never took it on their own: 25 browser
// passes against 2 `repair` calls, the last of them 98 minutes before the run ended.
test('a round records whether repair has grouped it, and repair marks the round verify wrote', async () => {
  const appRoot = await root();
  const failures = ['desktop form projection failure: order-kanban:missing update form'];

  const byVerify = await recordRound(appRoot, failures, 1000);
  assert.equal(byVerify.repaired, false);

  // verify reading its own convergence verdict must not count as the grouping step.
  assert.equal((await recordRound(appRoot, failures, 1000, { via: 'verify' })).repaired, false);

  // The same observation, now actually grouped: one round, marked.
  const byRepair = await recordRound(appRoot, failures, 1000, { via: 'repair' });
  assert.equal(byRepair.repaired, true);
  assert.equal(byRepair.round, 1, 'reading the same observation twice is one round');

  // A new observation starts unrepaired again.
  assert.equal((await recordRound(appRoot, failures, 2000)).repaired, false);
});

// A run cannot decide to stop spending on something it is never shown the price of.
test('every round carries the failure curve and what the loop has cost', async () => {
  const appRoot = await root();
  await recordRound(appRoot, ['a', 'b', 'c'], 1000, { browserMs: 70_000 });
  await recordRound(appRoot, ['a', 'b'], 2000, { browserMs: 64_000 });
  const third = await recordRound(appRoot, ['a'], 3000, { browserMs: 12_000 });

  assert.deepEqual(third.curve, [3, 2, 1]);
  assert.equal(third.browserSeconds, 146);
});

// The longest recorded loop that finished took thirteen rounds and closed everything, so
// the backstop has to sit far above that: it is for a loop nobody is watching, not for a
// loop that is taking a while.
test('the runaway backstop sits far above any measured loop', async () => {
  const { RUNAWAY_LIMIT } = await import('../scripts/repair.mjs');
  assert.ok(RUNAWAY_LIMIT >= 20, 'a limit near a real loop ships the defects the next round would fix');

  const appRoot = await root();
  let history = null;
  for (let round = 1; round <= RUNAWAY_LIMIT; round += 1) {
    // Never the same failures twice and always a new low would be dishonest; this churns
    // like the recorded run did, so neither progress stop can be what fires.
    history = await recordRound(appRoot, Array.from({ length: 5 + (round % 3) }, (_, i) => `r${round}-f${i}`), round * 1000);
  }
  assert.equal(history.round, RUNAWAY_LIMIT);
  assert.ok(history.repeated <= 1, 'the failures kept moving, so this is not a stall');
});

// The gate itself: while a stall has never been grouped by file, the browser pass is
// held — and the way out is the one command that opens no browser. `verify` reading its
// own verdict must not clear the gate; only actually running `forge repair` does.
test('a stall holds the browser pass until repair has run', async () => {
  const { mkdir, writeFile } = await import('node:fs/promises');
  const { repairPlan } = await import('../scripts/repair.mjs');
  const { convergence } = await import('../scripts/stages.mjs');

  const appRoot = await root();
  await mkdir(path.join(appRoot, '.manus'), { recursive: true });
  await mkdir(path.join(appRoot, 'industry'), { recursive: true });
  await writeFile(
    path.join(appRoot, 'industry/final-app-definition.json'),
    JSON.stringify({ app: { views: [{ id: 'order-kanban' }], entities: [], roles: {} } }),
  );
  const failures = ['order-kanban:missing update form'];
  await writeFile(path.join(appRoot, '.manus/browser-observation.json'), JSON.stringify({
    schemaVersion: 2,
    operationMode: 'create',
    desktop: { formProjectionFailures: failures, primaryTaskFlows: [] },
    mobile: {},
  }));
  for (const at of [1000, 2000, 3000]) await recordRound(appRoot, failures, at, { browserMs: 70_000 });

  const held = await convergence(appRoot);
  assert.equal(held.convergence.verdict, 'stalled');
  assert.equal(held.convergence.repairNotRun, true);
  // And the gate does not wait for a stall. Two rounds reporting the same claims is
  // enough: refusing the browser costs a free command, so it may fire early, while the
  // `stalled` stop that withholds the next step stays strict.
  assert.ok(STALL_LIMIT <= 2, 'the grouping gate is specified at two rounds');
  // Reading the verdict again is still not the grouping step.
  assert.equal((await convergence(appRoot)).convergence.repairNotRun, true);

  await repairPlan(appRoot);
  assert.notEqual((await convergence(appRoot)).convergence.repairNotRun, true);
});

// The gate fires on a loop that is converging perfectly well: it is not a verdict about
// the loop, it is a cheap step the loop keeps skipping. One round is never enough --
// there is nothing to compare it to.
test('the grouping gate fires on the second round of the same claims, not the first', async () => {
  const { mkdir, writeFile, stat } = await import('node:fs/promises');
  const { repairPlan } = await import('../scripts/repair.mjs');
  const { convergence } = await import('../scripts/stages.mjs');

  const appRoot = await root();
  await mkdir(path.join(appRoot, '.manus'), { recursive: true });
  await mkdir(path.join(appRoot, 'industry'), { recursive: true });
  await writeFile(
    path.join(appRoot, 'industry/final-app-definition.json'),
    JSON.stringify({ app: { views: [{ id: 'order-kanban' }], entities: [], roles: {} } }),
  );
  const observation = path.join(appRoot, '.manus/browser-observation.json');
  // The same claim each round, wearing a line number that moved -- the shape the
  // byte-identical counter cannot see.
  const failuresAt = line => [`order-kanban:missing update form @ views/order-kanban.tsx:${line}:7`];
  const browserRound = async line => {
    await writeFile(observation, JSON.stringify({
      schemaVersion: 2,
      operationMode: 'create',
      desktop: { formProjectionFailures: failuresAt(line), primaryTaskFlows: [] },
      mobile: {},
    }));
    await recordRound(appRoot, failuresAt(line), (await stat(observation)).mtimeMs, { browserMs: 70_000 });
    return convergence(appRoot);
  };

  assert.equal(await browserRound(31), null, 'one round has nothing to compare against');

  const second = await browserRound(44);
  assert.equal(second.convergence.repairNotRun, true);
  assert.equal(second.convergence.verdict, 'repair-required', 'held, but not called a stall');
  assert.deepEqual(second.convergence.progress.failureCurve, [1, 1]);
  assert.equal(second.convergence.progress.browserSecondsSoFar, 140);

  // The free step clears it and the loop carries on to the browser.
  await repairPlan(appRoot);
  assert.equal(await convergence(appRoot), null, 'nothing left to say once the grouping is read');
});
