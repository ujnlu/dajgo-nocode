import test from 'node:test';
import assert from 'node:assert/strict';
import { mkdtemp, readdir, readFile, rm, writeFile, mkdir } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import path from 'node:path';
import { scratchDir } from './paths.mjs';
import {
  DELIVERY_BUDGET_MS, budgetLine, deliveryBudget, deliveryState, duration, isStage, logPath, parseLedger,
  recordStage, repairLoopLine, repairLoopStop, stageRoot, summarize, summaryLine,
} from '../scripts/flow-log.mjs';

// The run this instrument exists because of: a ko-KR security console, prose request,
// industry pack covering 14% of it, hand-authored derive payload, a second run root, and
// ~50 source files read out of a fragment whose own headers say not to read them.
// 17.2 minutes end to end. Every stage timing below is the real one, paired off the
// transcript's tool-call timestamps.
// The first of that run's two roots, stage by stage: brief, the authoring turn's two
// derives, scaffold, fixtures, verify, and the fixture review that followed it. (`doctor`
// ran first and is not a stage — it takes no run root.)
const ROOT_A = [
  ['brief', 1.501], ['derive', 1.830], ['derive', 1.628],
  ['scaffold', 10.207], ['fixtures', 1.273], ['verify', 6.721], ['fixtures', 1.305],
];

function ledgerOf(stages, gapSeconds) {
  let clock = Date.parse('2026-08-29T23:51:58.879Z');
  return stages.map(([command, seconds], index) => {
    clock += (gapSeconds[index] ?? 30) * 1000 + seconds * 1000;
    return { command, status: 'ok', ms: Math.round(seconds * 1000), endedAt: clock };
  });
}

function intervalsOf(rows) {
  const base = Date.parse('2026-09-03T00:00:00.000Z');
  return rows.map(([command, start, end, status = 'ok']) => ({
    command, status, ms: (end - start) * 1000, endedAt: base + end * 1000,
  }));
}

test('overlapping commands count once on the wall clock and retain their raw cost', () => {
  const stages = intervalsOf([
    ['brief', 0, 1], ['smoke', 3, 7], ['verify', 2, 12], ['fixtures', 14, 15],
  ]);
  const totals = summarize(stages);
  assert.equal(totals.commandMs, 12_000);
  assert.equal(totals.rawCommandMs, 16_000);
  assert.equal(totals.betweenMs, 3_000);
  assert.equal(totals.totalMs, 15_000);
  assert.equal(totals.commandMs + totals.betweenMs, totals.totalMs);
});

test('wall-clock bounds do not depend on concurrent ledger append order', () => {
  const stages = intervalsOf([['verify', 2, 12], ['smoke', 0, 10]]);
  const totals = summarize(stages);
  assert.equal(totals.totalMs, 12_000);
  assert.equal(totals.commandMs, 12_000);
  assert.equal(totals.rawCommandMs, 20_000);
  assert.equal(totals.betweenMs, 0);
});

test('budget gaps exclude time covered by a concurrent command', () => {
  const stages = intervalsOf([
    ['brief', 0, 1], ['smoke', 3, 7], ['fixtures', 9, 10], ['verify', 2, 12],
    ['fixtures', 14, 15],
  ]);
  const budget = deliveryBudget(stages, { now: stages.at(-1).endedAt });
  assert.equal(budget.commandMs, 12_000);
  assert.equal(budget.rawCommandMs, 17_000);
  assert.equal(budget.gapMs, 3_000);
  assert.deepEqual(budget.largestGaps, ['2.0s before fixtures', '1.0s before verify']);
  assert.equal(budget.commandMs + budget.gapMs, budget.elapsedMs);
});

test('the summary splits pipeline time from the turns between it', () => {
  // Gaps as the transcript shows them: the authoring turn before the first derive was the
  // expensive one, and every stage timing here is the real one.
  const stages = ledgerOf(ROOT_A, [0, 64, 42, 8, 8, 18, 56]);

  const totals = summarize(stages);
  assert.equal(totals.stages, 7);
  // The pipeline half. Its whole point is being small — if this number is what grew, the
  // regression is here and the ledger says so.
  assert.ok(totals.commandMs < 30_000, `commands ${duration(totals.commandMs)}`);
  // The other half, the larger one, which is the finding.
  assert.ok(totals.betweenMs > 5 * totals.commandMs, `between ${duration(totals.betweenMs)}`);
  assert.equal(totals.commandMs + totals.betweenMs, totals.totalMs);

  const line = summaryLine(stages.at(-1), totals);
  assert.equal(line.split('\n').length, 1, 'one line, or it is not a flow log');
  assert.match(line, /in commands/u);
  assert.match(line, /between them/u);
  assert.doesNotMatch(line, /run \d+ in this root/u, 'one brief is one run');
});

// A reused run root — an A/B lane alternating arms, a restart, a second attempt — appends
// to the same ledger. Summed whole, the idle time between the runs is charged to
// `between`, which is the one number this file exists to make trustworthy.
test('a second run in one root is a second run, not a two-hour model turn', async () => {
  const root = await scratchDir('flow-');
  const base = Date.parse('2026-01-01T00:00:00.000Z');
  const stage = (command, ms, endedAt) => recordStage(root, { command, status: 'ok', ms, endedAt });
  await stage('brief', 600, base);
  await stage('scaffold', 6_000, base + 16_600);
  // Two hours later, the same lane runs the other arm in the same root.
  await stage('brief', 600, base + 7_200_000);
  const line = await stage('scaffold', 6_000, base + 7_216_600);

  const totals = summarize(parseLedger(await readFile(logPath(root), 'utf8')));
  assert.equal(totals.stages, 2, 'the current run, not the ledger');
  assert.equal(totals.commandMs, 6_600);
  assert.equal(totals.betweenMs, 10_600, 'the turn inside this run, not the wait before it');
  assert.match(line, /run 2 in this root/u, 'and the reuse is visible, not silent');

  // Every stage is still on disk: the boundary is a reading of the ledger, not a truncation.
  assert.equal(parseLedger(await readFile(logPath(root), 'utf8')).length, 4);
  await rm(root, { recursive: true, force: true });
});

// An instrument that leaves a directory behind in whatever cwd it was run from is a cost,
// not a free measurement. `doctor` answers "can this install run at all" and is asked from
// anywhere — including `node --test` in a checkout, which is how this was found: two
// `doctor` runs left a `forge/` and a ledger in the repository root.
test('a command with no run root leaves nothing behind', async () => {
  const root = await scratchDir('flow-');
  const before = await readdir(root);
  assert.equal(isStage('doctor'), false);
  assert.equal(isStage('prd-payload'), false);
  assert.deepEqual(await readdir(root), before, 'no forge/ conjured out of a cwd');
  await rm(root, { recursive: true, force: true });
});

// A session that never briefs — `redomain` on an existing root, or one picked up midway —
// has no structural boundary to find, and summing it whole is the honest reading.
test('a ledger with no brief is summed whole', () => {
  const stages = ledgerOf([['scaffold', 6], ['verify', 4]], [0, 10]);
  assert.equal(summarize(stages).stages, 2);
  assert.equal(summarize(stages).run, 1);
});

// A fold that loses which side of the subtraction is which reports a fast pipeline and a
// slow one identically. The gap is measured to the stage's *start*; counting to its end
// would fold the command's own duration into the turn before it.
test('the gap is the turn before the stage, not the stage itself', async () => {
  const root = await scratchDir('flow-');
  const base = Date.parse('2026-01-01T00:00:00.000Z');
  await recordStage(root, { command: 'brief', status: 'ok', ms: 2_000, endedAt: base });
  // Ten seconds of thinking, then a twenty-second scaffold.
  await recordStage(root, { command: 'scaffold', status: 'ok', ms: 20_000, endedAt: base + 30_000 });

  const ledger = parseLedger(await readFile(logPath(root), 'utf8'));
  assert.deepEqual(ledger.map(stage => stage.command), ['brief', 'scaffold']);
  assert.match(await readFile(logPath(root), 'utf8'), /gap=10\.0s/u);

  const totals = summarize(ledger);
  assert.equal(totals.commandMs, 22_000);
  assert.equal(totals.betweenMs, 10_000);
  assert.equal(totals.totalMs, 32_000);
  await rm(root, { recursive: true, force: true });
});

test('a failed stage stays in the ledger as the round trip it cost', async () => {
  const root = await scratchDir('flow-');
  const base = Date.parse('2026-01-01T00:00:00.000Z');
  await recordStage(root, { command: 'derive', status: 'fail', ms: 1_500, endedAt: base });
  const line = await recordStage(root, { command: 'derive', status: 'ok', ms: 1_400, endedAt: base + 60_000 });
  assert.match(line, /1 failed/u);
  assert.equal(summarize(parseLedger(await readFile(logPath(root), 'utf8'))).failed, 1);
  await rm(root, { recursive: true, force: true });
});

// An instrument that can fail the thing it measures is worse than no instrument.
test('an unwritable root costs the ledger and never the command', async () => {
  const root = await scratchDir('flow-');
  await mkdir(path.join(root, 'forge'), { recursive: true });
  // A directory where the log file goes: every write to that path fails, whatever the
  // permissions on the tree are.
  await mkdir(logPath(root), { recursive: true });
  const line = await recordStage(root, { command: 'verify', status: 'ok', ms: 4_000, endedAt: Date.now() });
  assert.match(line, /nocode flow · verify ok 4\.0s/u);
  await rm(root, { recursive: true, force: true });
});

test('the ledger survives a line nothing wrote', async () => {
  const root = await scratchDir('flow-');
  await mkdir(path.join(root, 'forge'), { recursive: true });
  await writeFile(logPath(root), '# a header\nnot a stage line at all\n', 'utf8');
  const line = await recordStage(root, { command: 'brief', status: 'ok', ms: 1_500, endedAt: Date.now() });
  assert.match(line, /stage 1/u, 'unparseable history is no history, not a crash');
  await rm(root, { recursive: true, force: true });
});

test('durations read as durations at every scale', () => {
  assert.equal(duration(4_035), '4.0s');
  assert.equal(duration(59_900), '59.9s');
  assert.equal(duration(894_000), '14m54s');
  assert.equal(duration(65_000), '1m05s');
  assert.equal(duration(3_930_000), '1h05m');
});

// `prd-payload`'s first positional is a document and `doctor` has none. Resolving either
// as a run root writes the ledger beside a file instead of into the run.
test('the ledger goes to the run root, and only commands that have one', () => {
  assert.equal(stageRoot(['./app']), path.resolve('./app'));
  assert.equal(stageRoot([]), path.resolve('.'));
  for (const command of ['brief', 'derive', 'redomain', 'scaffold', 'render', 'fixtures', 'verify', 'preview', 'judge']) {
    assert.equal(isStage(command), true, command);
  }
  for (const command of ['doctor', 'prd-payload', 'precompute', 'corpus']) {
    assert.equal(isStage(command), false, command);
  }
});

// The sequence used to run on through `judge-business` and `judge-url`. Both are self-scored
// reports that cost minutes each, and a run had to pay for them before anything said "hand it
// over" — measured, that was two judges after a green `smoke` on every delivery, for numbers
// nobody had asked for. They are still recorded when run; they no longer close anything.
test('delivery closes at smoke; the judges are reports outside the sequence', () => {
  const stage = command => ({ command, status: 'ok', ms: 1, endedAt: 1 });
  const partial = ['scaffold', 'verify'].map(stage);
  assert.deepEqual(deliveryState(partial, { command: 'smoke' }), {
    closedBefore: false, closesNow: true,
  });
  assert.deepEqual(deliveryState(partial.slice(0, 1), { command: 'smoke' }), {
    closedBefore: false, closesNow: false,
  }, 'smoke cannot substitute for verify');
  const failedVerify = partial.map(entry => entry.command === 'verify'
    ? { ...entry, status: 'fail' }
    : entry);
  assert.equal(deliveryState(failedVerify, { command: 'smoke' }).closesNow, false);
  // Neither judge closes a sequence that smoke has not, and neither is needed once it has.
  for (const judge of ['judge-business', 'judge-url']) {
    assert.equal(deliveryState(partial, { command: judge }).closesNow, false, judge);
  }
  const delivered = [...partial, stage('smoke')];
  assert.deepEqual(deliveryState(delivered, { command: 'judge-url' }),
    { closedBefore: true, closesNow: false });
});

test('a rebuild discards gates collected before it, including a failed rebuild', () => {
  for (const command of ['scaffold', 'redomain']) {
    for (const status of ['ok', 'fail']) {
      const stages = runOf([
        ['brief', 1, 0], ['scaffold', 1, 0], ['verify', 1, 0], [command, 1, 0],
      ]);
      stages.at(-1).status = status;
      assert.equal(deliveryState(stages).closesNow, false, `${command} ${status}`);
      const withSmoke = [...stages, { ...stages.at(-1), command: 'smoke', status: 'ok' }];
      assert.equal(deliveryBudget(withSmoke, { now: withSmoke.at(-1).endedAt }).deliveredBy, null);
    }
  }
});

test('a gate failure invalidates its earlier pass and all downstream passes', () => {
  const stages = runOf([
    ['brief', 1, 0], ['scaffold', 1, 0], ['verify', 1, 0],
    ['smoke', 1, 0], ['verify', 1, 0],
  ], { failing: new Set([4]) });
  assert.deepEqual(deliveryState(stages), { closedBefore: false, closesNow: false });
  const retry = { ...stages.at(-1), status: 'ok' };
  assert.equal(deliveryState([...stages, retry]).closedBefore, false,
    'retrying verify must not revive the smoke from before its failure');
  assert.equal(deliveryState([...stages, retry], { command: 'verify' }).closesNow, false,
    'a retried verify is not itself the delivery');
  assert.equal(deliveryState([...stages, retry], { command: 'smoke' }).closesNow, true,
    'the smoke after the retried verify is');
});

test('a formerly delivered product is no longer closed after a failed gate', () => {
  const stages = runOf([
    ['brief', 1, 0], ['scaffold', 1, 0], ['verify', 1, 0],
    ['smoke', 1, 0], ['judge-business', 1, 0], ['judge-url', 1, 0], ['verify', 1, 0],
  ], { failing: new Set([6]) });
  assert.deepEqual(deliveryState(stages), { closedBefore: false, closesNow: false });
  // Delivered at `smoke` (4s in); the two judges after it are reports, not the delivery.
  assert.equal(deliveryBudget(stages).elapsedMs, 4_000,
    'time to first valid delivery remains a historical measurement');
});

test('delivery state cannot borrow completion or gates from a previous run', () => {
  const stages = runOf([
    ['brief', 1, 0], ['scaffold', 1, 0], ['verify', 1, 0],
    ['smoke', 1, 0], ['judge-business', 1, 0], ['judge-url', 1, 0],
    ['brief', 1, 30], ['scaffold', 1, 0],
  ]);
  assert.deepEqual(deliveryState(stages), { closedBefore: false, closesNow: false });
  const current = runOf([['verify', 1, 0]]);
  assert.deepEqual(deliveryState([...stages, ...current]), { closedBefore: false, closesNow: true });
});

test('the CLI records the two judge modes as different ledger stages', async () => {
  const cli = await readFile(new URL('../nocode.mjs', import.meta.url), 'utf8');
  assert.match(cli, /flag\('business'\) \? 'judge-business' : 'judge-url'/u);
  assert.match(cli, /command: ledgerCommand/u);
});

// --- the end-to-end budget ---------------------------------------------------------------
//
// The ten-minute budget used to be stated over `cmd=` alone, and every one of the eight
// delivered runs of one evaluation set answered the same way: the pipeline was inside it
// (1.5-5.7 minutes of commands) and the run was not (11.9-23.7 minutes from `brief` to a
// delivered product, median 19.0). Both sentences were true and the checked one was not the
// one anybody was asking about — a budget on `cmd=` cannot be missed by any amount of model
// time, which makes it a measurement of the wrong thing rather than a lenient one.
//
// The timings below are one of those runs, stage by stage, off its own ledger.

// PRD-8 of that set (a ko-KR vehicle-gate console), through its first delivered URL judge.
const DELIVERED = [
  ['brief', 0.5, 0], ['derive', 0.5, 15.9], ['derive', 0.4, 366.0], ['scaffold', 7.0, 18.5],
  ['fixtures', 0.2, 9.8], ['fixtures', 0.1, 252.6], ['redomain', 10.1, 25.8],
  ['fixtures', 0.2, 11.7], ['fixtures', 0.2, 8.0], ['verify', 10.3, 5.1],
  ['fixtures', 0.2, 122.7], ['fixtures', 0.3, 0.1], ['verify', 15.0, 4.2],
  ['redomain', 13.9, 30.4], ['fixtures', 0.1, 11.9], ['fixtures', 0.1, 12.7],
  ['fixtures', 0.2, 0.1], ['verify', 16.4, 6.3], ['preview', 2.7, 15.0],
  ['smoke', 22.8, 6.9], ['fixtures', 0.1, 14.7], ['fixtures', 0.3, 0.1],
  ['judge-business', 0, 0], ['judge-url', 29.0, 6.8],
];

function runOf(rows, { failing = new Set() } = {}) {
  let clock = Date.parse('2026-08-30T09:36:07.700Z');
  return rows.map(([command, seconds, gap], index) => {
    clock += gap * 1000 + seconds * 1000;
    return {
      command,
      status: failing.has(index) ? 'fail' : 'ok',
      ms: Math.round(seconds * 1000),
      endedAt: clock,
    };
  });
}

test('the budget is wall clock from brief to a delivered product, gap included', () => {
  const budget = deliveryBudget(runOf(DELIVERED));
  assert.equal(budget.verdict, 'over');
  assert.equal(budget.deliveredBy, 'scaffold → verify → smoke');
  // 17m05s on the run's own ledger to its first green `smoke` (17m56s when the two judges
  // after it still counted as stages). The commands were 1m41s of it — inside any budget
  // anybody has proposed, which is exactly why they are not the measurement.
  assert.equal(duration(budget.elapsedMs), '17m05s');
  assert.equal(duration(budget.commandMs), '1m41s');
  assert.equal(budget.commandMs + budget.gapMs, budget.elapsedMs);
  assert.ok(budget.gapMs > budget.commandMs * 5);
  assert.equal(budget.targetMs, DELIVERY_BUDGET_MS);
});

test('the largest gaps are named by the stage each one ran into', () => {
  // Which turn was expensive is the whole diagnosis, and on all eight measured runs the
  // answer was the same two: the authoring turn before the accepted `derive` (4m47s-8m44s)
  // and the fixture review before the second `fixtures` (3m05s-5m19s).
  const budget = deliveryBudget(runOf(DELIVERED));
  assert.equal(budget.largestGaps[0], '6m06s before derive');
  assert.equal(budget.largestGaps[1], '4m13s before fixtures');
  assert.equal(budget.largestGaps.length, 3);
});

test('a run inside the budget reads ok, and the line says both halves', () => {
  const quick = runOf([
    ['brief', 0.5, 0], ['derive', 0.5, 27.0], ['derive', 0.5, 120.0], ['scaffold', 6.9, 4.9],
    ['fixtures', 0.1, 9.4], ['fixtures', 0.2, 60.0], ['verify', 10.2, 6.0],
    ['preview', 2.2, 10.4], ['smoke', 15.7, 9.6],
    ['judge-business', 0, 0], ['judge-url', 26.5, 23.0],
  ]);
  const budget = deliveryBudget(quick);
  assert.equal(budget.verdict, 'ok');
  assert.match(budgetLine(budget), /^nocode budget · ok · prompt→app /u);
  assert.match(budgetLine(budget), /commands, .* outside commands/u);
  assert.doesNotMatch(budgetLine(budget), /model turns/u);
});

test('a run that has not delivered yet is pending, and pending past the target is over', () => {
  // `pending` is never a pass: a run that stopped before `judge` has not handed anything
  // over, and one that is still going has not stopped spending either.
  const partial = runOf(DELIVERED.slice(0, 10));
  const now = partial[partial.length - 1].endedAt + 1000;
  // 12m24s in, and no product handed over yet.
  assert.equal(deliveryBudget(partial, { now }).verdict, 'pending');
  assert.equal(deliveryBudget(partial, { now, targetMs: 10 * 60 * 1000 }).verdict, 'over');
});

test('delivery is all three closing stages in order, not any judge that ran', () => {
  // A judge before the product verified is not the delivery of it — that shape is a
  // preview being looked at, and counting it would stop the clock early.
  const early = runOf([
    ['brief', 0.5, 0], ['scaffold', 7.0, 300.0], ['preview', 2.5, 5.0], ['judge-url', 29.0, 5.0],
  ]);
  assert.equal(deliveryBudget(early, { now: early[early.length - 1].endedAt }).verdict, 'pending');
  // A failed `verify` does not close it either.
  const refused = runOf(
    [['brief', 0.5, 0], ['scaffold', 7.0, 60.0], ['verify', 12.0, 5.0],
      ['smoke', 20.0, 5.0], ['judge-business', 2.0, 1.0], ['judge-url', 29.0, 5.0]],
    { failing: new Set([2]) },
  );
  assert.equal(deliveryBudget(refused, { now: refused[refused.length - 1].endedAt }).verdict, 'pending');
});

// The 59-module 宴请酒店 run, off its own ledger: green at its first URL judge, then a second
// lap because that judge reported two blockers — `redomain`, a second `restore`, a second
// seeding round, and verify/preview/smoke/judge again. The person watching waited 24
// minutes; the report they were handed said `ok · 10m17s of 15m00s`.
const REPAIRED = [
  ['brief', 0.4, 0], ['derive', 0.3, 19.9], ['derive', 0.2, 173.0], ['derive', 0.2, 20.0],
  ['scaffold', 9.9, 12.6], ['restore', 0.2, 66.0], ['fixtures', 0.2, 8.8],
  ['fixtures', 0.1, 26.8], ['fixtures', 0.1, 87.0], ['fixtures', 0.2, 33.0],
  ['verify', 5.8, 10.0], ['preview', 1.7, 10.5], ['smoke', 46.8, 8.0],
  ['judge-business', 0, 0], ['judge-url', 63.0, 12.0],
  // 交付之后的第二圈:预算旧的读法把这一整段丢掉了。
  ['redomain', 10.3, 300.0], ['restore', 0.2, 14.5], ['fixtures', 0.2, 18.5],
  ['verify', 5.9, 55.0], ['verify', 5.9, 4.0], ['verify', 5.9, 17.0], ['fixtures', 0.2, 40.0],
  ['fixtures', 0.3, 8.0], ['verify', 4.8, 13.0], ['preview', 2.6, 19.0],
  ['smoke', 46.8, 8.0], ['judge-business', 0, 0], ['judge-url', 63.0, 22.0],
];

test('交付之后又转的那一圈也在钟上，不然报告和人手里的表对不上', () => {
  const budget = deliveryBudget(runOf(REPAIRED));
  // 头一次交付仍然是头一次交付:这个数字是预算标定的那个,跨运行比较的也是它。
  // 9m02s 到第一次绿的 `smoke`;两个 judge 是报告,它们那 75 秒记在交付之后。
  assert.equal(duration(budget.elapsedMs), '9m02s');
  assert.equal(budget.deliveredBy, 'scaffold → verify → smoke');
  // 而整轮 21m22s(末尾那次 judge 收尾),判定读的是这个 —— 第 9 分钟绿过一次,不能让 24 分钟的运行判成 ok。
  assert.equal(duration(budget.sessionMs), '21m22s');
  assert.equal(budget.verdict, 'over');
  // 第二圈自己也要说得出来:花了多久、跑了哪些、末尾有没有重新验过。
  assert.equal(duration(budget.afterDelivery.ms), '12m20s');
  assert.equal(budget.afterDelivery.ran,
    'judge-business → judge-url → redomain → restore → fixtures → verify → preview → smoke');
  assert.equal(budget.afterDelivery.redelivered, true);
  assert.equal(budget.afterDelivery.ms + budget.elapsedMs, budget.sessionMs);
  // 而且要在那一行里,因为被贴进报告的是那一行。
  const line = budgetLine(budget);
  assert.match(line, /^nocode budget · OVER · prompt→app 9m02s of 15m00s/u);
  assert.match(line, /\+12m20s after it \(judge-business → judge-url → redomain → restore/u);
  assert.match(line, /21m22s in all/u);
});

test('第二圈没有重新验过,是比慢更坏的那一种', () => {
  // 只补种子、不再 verify/judge:时间花掉了,产品在交付之后被改过而没人再验一遍。
  const budget = deliveryBudget(runOf([
    ['brief', 0.5, 0], ['scaffold', 7.0, 60.0], ['verify', 12.0, 5.0],
    ['smoke', 20.0, 5.0], ['judge-business', 0, 0], ['judge-url', 29.0, 5.0],
    ['fixtures', 0.2, 90.0], ['preview', 2.5, 30.0],
  ]));
  assert.equal(budget.afterDelivery.redelivered, false);
  assert.match(budgetLine(budget), /not re-verified/u);
});

test('a later rebuild invalidates an earlier second-lap delivery', () => {
  const stages = runOf([...REPAIRED, ['redomain', 2, 0]]);
  assert.equal(deliveryBudget(stages).afterDelivery.redelivered, false);
  assert.deepEqual(deliveryState(stages), { closedBefore: false, closesNow: false });
});

test('commands crossing the first delivery boundary are clipped for the repair lap', () => {
  const stages = intervalsOf([
    ['brief', 0, 1], ['scaffold', 1, 2], ['verify', 2, 3], ['smoke', 3, 4],
    ['judge-business', 4, 5], ['judge-url', 5, 6],
    ['fixtures', 2, 8], ['preview', 5, 9],
  ]);
  // Delivered at `smoke` (t=4). `fixtures` started before that and is clipped to [4, 8];
  // the two judges after it are the second lap's first two commands.
  const budget = deliveryBudget(stages);
  assert.equal(budget.afterDelivery.ms, 5_000);
  assert.equal(budget.afterDelivery.commandMs, 5_000);
  assert.equal(budget.afterDelivery.rawCommandMs, 12_000);
});

test('停在第一次交付的运行，读法一个字都没变', () => {
  const quick = runOf([
    ['brief', 0.5, 0], ['scaffold', 6.9, 4.9], ['verify', 10.2, 6.0], ['smoke', 15.0, 5.0],
  ]);
  const budget = deliveryBudget(quick);
  assert.equal(budget.afterDelivery, null);
  assert.equal(budget.sessionMs, budget.elapsedMs);
  assert.equal(budget.verdict, 'ok');
  assert.doesNotMatch(budgetLine(budget), /after it/u);
});

test('the budget measures the current run, not every run this root has held', () => {
  // Same boundary `summarize` uses, and for the same reason: an A/B bench alternating arms
  // in one lane measured 13.2s of commands and `between 2h00m`, none of it a model turn.
  const first = runOf([['brief', 0.5, 0], ['scaffold', 7.0, 60.0], ['verify', 12.0, 5.0],
    ['smoke', 20.0, 5.0]]);
  const second = runOf([['brief', 0.5, 0], ['scaffold', 7.0, 30.0], ['verify', 12.0, 5.0],
    ['smoke', 20.0, 5.0]])
    .map(stage => ({ ...stage, endedAt: stage.endedAt + 2 * 60 * 60 * 1000 }));
  const budget = deliveryBudget([...first, ...second]);
  assert.equal(budget.verdict, 'ok');
  assert.equal(budget.stages, 4);
  assert.ok(budget.elapsedMs < 3 * 60 * 1000);
});

test('a root with no ledger has no budget rather than a made-up one', () => {
  assert.equal(deliveryBudget([]), null);
  assert.equal(deliveryBudget(null), null);
  assert.equal(budgetLine(null), null);
});

test('`budget` takes a run root and is still not a stage', () => {
  // It reads the ledger. An instrument that appends a line to what it measures reports its
  // own cost as the run's.
  assert.equal(isStage('budget'), false);
  assert.equal(isStage('verify'), true);
});

test('the summary names which stages failed, not only how many', () => {
  // Reconstructed once by hand from a real pair of pastes: a `3 failed` line and, a minute
  // later, a verdict whose own budget said 13 stages / 18.1s. Subtracting the two was the
  // only way to learn what had run in between — and the ledger held the commands the whole
  // time. Failed stage, retried, failed again, then a green one: the repair loop's shape.
  const totals = summarize(ledgerOf(
    [['brief', 1.5], ['derive', 1.8], ['derive', 1.6], ['scaffold', 10.2], ['verify', 6.9]],
    [0, 60, 40, 10, 20],
  ).map((stage, index) => ({ ...stage, status: [1, 2, 4].includes(index) ? 'fail' : 'ok' })));

  assert.equal(totals.failed, 3);
  // Distinct, because a loop that retried `derive` twice has one problem, not two.
  assert.deepEqual(totals.failedCommands, ['derive', 'verify']);
  assert.match(summaryLine({ command: 'verify', status: 'fail', ms: 6900 }, totals),
    /3 failed \(derive, verify\)/u);
});

test('a long repair loop names four and counts the rest', () => {
  const commands = ['brief', 'derive', 'scaffold', 'fixtures', 'verify', 'smoke', 'judge'];
  const totals = summarize(ledgerOf(commands.map(command => [command, 1]), commands.map(() => 5))
    .map((stage, index) => ({ ...stage, status: index === 0 ? 'ok' : 'fail' })));

  assert.equal(totals.failed, 6);
  assert.match(summaryLine({ command: 'judge', status: 'fail', ms: 1000 }, totals),
    /6 failed \(derive, scaffold, fixtures, verify \+2 more\)/u);
});

// 超预算要说在每一轮都活得下来的那一行上。
//
// 判决 `deliveryBudget()` 一直算得出来，`verify` 也一直把它放进自己的 JSON —— 而那份 JSON
// 是这条流水线里最大的一块输出。一次实测运行跑了 3h19m（预算 15 分钟，超 13 倍），打了四十
// 多行流水线日志，没有一行提过预算：判决落在 `...[14267 chars omitted]...` 被砍掉的那一段里。
// 同一次运行里 `verify` 连着失败 5 次、每次 6 分钟，两项 findings 纹丝不动。
function loopLedger({ verifyFailures, gapSeconds = 90, verifySeconds = 388 }) {
  const rows = [['brief', 0.5]];
  for (let round = 0; round < verifyFailures; round += 1) {
    rows.push(['redomain', 20], ['fixtures', 0.2], ['verify', verifySeconds]);
  }
  const ledger = ledgerOf(rows, rows.map(() => gapSeconds));
  for (const stage of ledger) if (stage.command === 'verify') stage.status = 'fail';
  return ledger;
}

test('预算之内的运行,这一行一个字都不变', () => {
  // 先钉住「不说话」那一端。一条只会加话的判据挡不住把话加到所有行上。
  const ledger = ledgerOf([['brief', 0.5], ['derive', 2], ['scaffold', 20]], [5, 5, 5]);
  const line = summaryLine(ledger.at(-1), summarize(ledger));
  assert.doesNotMatch(line, /OVER/u);
  assert.doesNotMatch(line, /failed \d+×/u);
});

test('超了预算,说出超了多少、以及时间花在命令外面', () => {
  const ledger = loopLedger({ verifyFailures: 2 });
  const totals = summarize(ledger);
  assert.ok(totals.totalMs > 15 * 60 * 1000, '这个账本本来就该超预算,否则下面断言的是别的东西');
  const line = summaryLine(ledger.at(-1), totals);
  assert.match(line, /OVER the 15m00s budget/u);
  assert.match(line, /outside commands/u);
  assert.equal(line.split('\n').length, 1, '还是一行');
});

test('同一个阶段反复失败要被点名,三次起判为循环', () => {
  // 两次不是循环:可能是修好了上一个、撞见下一个。三次开始,重跑一遍不会让它变。
  const twice = summarize(loopLedger({ verifyFailures: 2 }));
  assert.deepEqual(twice.repeatedFailures, [{ command: 'verify', count: 2 }]);
  const twiceLine = summaryLine(loopLedger({ verifyFailures: 2 }).at(-1), twice);
  assert.match(twiceLine, /verify has failed 2×/u);
  assert.doesNotMatch(twiceLine, /repair loop/u, '两次还不该叫停');

  const fiveTimes = summarize(loopLedger({ verifyFailures: 5 }));
  assert.deepEqual(fiveTimes.repeatedFailures, [{ command: 'verify', count: 5 }]);
  const line = summaryLine(loopLedger({ verifyFailures: 5 }).at(-1), fiveTimes);
  assert.match(line, /verify has failed 5×/u);
  assert.match(line, /repair loop rather than progress/u);
  assert.match(line, /deliver what works and report what does not/u);
});

test('只失败一次的阶段不进重复表', () => {
  // 第一次失败是信息,不是循环。把它也算进去,这条判据就会对每一个正常的修复轮开口,
  // 而一条对所有运行都开口的判据说不出任何事。
  const ledger = loopLedger({ verifyFailures: 1 });
  assert.deepEqual(summarize(ledger).repeatedFailures, []);
  assert.doesNotMatch(summaryLine(ledger.at(-1), summarize(ledger)), /failed \d+×/u);
});

// 不收敛的循环,第四次不再跑。
//
// 判据是**代价**不是次数,这一条是被数据逼出来的:一次实测运行里 `derive` 连着失败 8 次然后
// 成功,全程 4 分钟、8 次一共 1.6 秒 —— 那是正常收敛,一刀切「三次就停」会把它砍在第四次上。
// 同一次运行里 `verify` 失败 5 次、每次 6m28s,两项 findings 从第一次到第五次一个数没动。
// 区别不在次数,在重试本身贵不贵:便宜的重试在逼近答案,昂贵的重试在重放同一个答案。
function failingLedger(command, times, seconds) {
  const rows = [['brief', 0.5], ...Array.from({ length: times }, () => [command, seconds])];
  const ledger = ledgerOf(rows, rows.map(() => 60));
  for (const stage of ledger) if (stage.command === command) stage.status = 'fail';
  return ledger;
}

test('昂贵的循环:三次失败、烧掉五分钟以上,第四次拦下', () => {
  const stop = repairLoopStop(failingLedger('verify', 3, 388), 'verify');
  assert.ok(stop, '三次 6m28s 的 verify 是这道门存在的全部理由');
  assert.equal(stop.failures, 3);
  assert.equal(stop.command, 'verify');
  assert.ok(stop.spentMs > 15 * 60 * 1000, '烧掉的时间要如实报出来,那是拦它的依据');
});

test('便宜的循环不拦 —— derive 失败八次也接着跑', () => {
  // 真实运行的形状:8 次失败、每次 0.2 秒,第 9 次成功。按次数的门会在第 4 次砍掉它。
  assert.equal(repairLoopStop(failingLedger('derive', 8, 0.2), 'derive'), null);
  // 而同样 8 次、每次 6 分钟的话就该拦 —— 证明放行的原因是代价,不是命令的名字。
  assert.ok(repairLoopStop(failingLedger('derive', 8, 360), 'derive'),
    '同一个命令、同样的次数,只有代价变了 —— 判据读的必须是代价');
});

test('两次不拦:第三次才到线', () => {
  assert.equal(repairLoopStop(failingLedger('verify', 2, 388), 'verify'), null);
  assert.ok(repairLoopStop(failingLedger('verify', 3, 388), 'verify'));
});

test('成功的那几次不算进循环', () => {
  // 跑过很多次但一直在成功,不是循环 —— 这条守的是「失败」这个词没有在实现里被丢掉。
  const ledger = ledgerOf(Array.from({ length: 6 }, () => ['verify', 388]), Array.from({ length: 6 }, () => 60));
  assert.equal(repairLoopStop(ledger, 'verify'), null);
});

test('拒绝的那段话说得出为什么停、以及停下来该做什么', () => {
  const line = repairLoopLine(repairLoopStop(failingLedger('verify', 3, 388), 'verify'));
  assert.match(line, /NOCODE_REPAIR_LOOP/u);
  assert.match(line, /失败 3 次/u);
  assert.match(line, /19m24s/u, '烧掉多少要是真数,不是形容词');
  assert.match(line, /--again/u, '逃生口要写在拒绝里 —— 一道没有出口的门会被绕开,而不是被遵守');
  assert.match(line, /交付已经成立的部分/u, '一条只说「停」不说「然后呢」的判据,读者只会重试');
});

test('上一轮的失败不算进这一轮', () => {
  // 复用的 run root 里,`brief` 划分运行边界。上一轮的三次失败带进这一轮,会让新的一轮
  // 第一次跑 verify 就被拦 —— 那是这道门最糟的失效方式:它看起来在工作。
  const previous = failingLedger('verify', 3, 388);
  const fresh = ledgerOf([['brief', 0.5], ['verify', 388]], [60, 60]);
  for (const stage of fresh) if (stage.command === 'verify') stage.status = 'fail';
  const clock = previous.at(-1).endedAt;
  assert.equal(repairLoopStop([...previous, ...fresh.map(s => ({ ...s, endedAt: s.endedAt + clock }))], 'verify'), null);
});
