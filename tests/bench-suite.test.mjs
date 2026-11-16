import assert from 'node:assert/strict';
import { mkdtemp, mkdir, writeFile, utimes } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import path from 'node:path';
import test from 'node:test';

import {
  acceptanceOf,
  applyWaiverDivergence,
  clocksOf,
  handPatchesOf,
  collectRun,
  commandWindows,
  compareSuites,
  contractStats,
  elapsedMs,
  outsideWindows,
  pipelineOf,
  roleEntries,
  usageOfTranscript,
  verdictOf,
} from '../bench/suite.mjs';

// `/usr/bin/time -v` prints `1:15:44` for one shape of run and `41:55.27` for another. The
// eight-run suite this gate was built against contained both, and reading the second as
// h:mm:ss is a 60x error that still looks like a plausible benchmark number.
test('both shapes of the elapsed field are read as the same unit', () => {
  assert.equal(elapsedMs('Elapsed (wall clock) time (h:mm:ss or m:ss): 1:15:44'), 4_544_000);
  assert.equal(elapsedMs('\tElapsed (wall clock) time (h:mm:ss or m:ss): 41:55.27\n'), 2_515_270);
  assert.equal(elapsedMs('Elapsed (wall clock) time (h:mm:ss or m:ss): 9.5'), 9_500);
  assert.equal(elapsedMs('no such line'), null);
});

test('three clocks are reported apart, and their disagreement is a number', () => {
  const clocks = clocksOf({
    startedAt: '2026-08-30T06:18:51Z',
    finishedAt: '2026-08-30T07:00:46Z',
    processTime: 'Elapsed (wall clock) time (h:mm:ss or m:ss): 41:55.27',
    agentMs: 2_513_629,
  });

  assert.equal(clocks.wallMs, 2_515_000);
  assert.equal(clocks.timedMs, 2_515_270);
  assert.equal(clocks.agentMs, 2_513_629);
  // A benchmark that reports one clock cannot say whether the others agreed with it.
  assert.equal(clocks.spreadMs, 1_641);
  assert.ok(clocks.spreadPct < 1);
});

// `--include-partial-messages` writes a `usage` block on every streamed chunk. Summing
// them over-counts by the number of chunks; the CLI's own `result` line is the only total.
test('usage comes from the result line, never from summing streamed partials', async () => {
  const root = await mkdtemp(path.join(tmpdir(), 'suite-usage-'));
  const file = path.join(root, 'claude.stream.jsonl');
  const partial = JSON.stringify({
    type: 'stream_event',
    event: { type: 'message_delta', usage: { output_tokens: 1000, cache_read_input_tokens: 278_414 } },
  });
  const toolTurn = JSON.stringify({
    type: 'assistant',
    message: { content: [{ type: 'tool_use', name: 'Bash', input: {} }, { type: 'tool_use', name: 'Bash', input: {} }] },
  });
  const result = JSON.stringify({
    type: 'result',
    subtype: 'success',
    is_error: false,
    num_turns: 136,
    total_cost_usd: 16.686457,
    duration_ms: 2_513_629,
    usage: { output_tokens: 137_675, cache_read_input_tokens: 22_987_214, output_tokens_details: { thinking_tokens: 58_331 } },
    modelUsage: { 'claude-opus-5[1m]': {} },
    permission_denials: [],
  });
  await writeFile(file, [partial, partial, partial, toolTurn, result].join('\n'));

  const usage = await usageOfTranscript(file);

  assert.equal(usage.status, 'pass');
  assert.equal(usage.outputTokens, 137_675, 'three 1000-token partials must not be added to the total');
  assert.equal(usage.cacheReadTokens, 22_987_214);
  assert.equal(usage.thinkingTokens, 58_331);
  assert.equal(usage.turns, 136);
  assert.equal(usage.costUsd, 16.69);
  assert.deepEqual(usage.models, ['claude-opus-5[1m]']);
  // Bash is where a run's hand-written scripts live: measured across the eight-run suite,
  // 1,087 Bash calls against 3 Write/Edit calls, so a patch detector reading tool names
  // would have reported three events for a suite that hand-wrote 58 scripts.
  assert.deepEqual(usage.toolCalls, { Bash: 2 });
});

test('a transcript with no result line is blocked, not scored as free', async () => {
  const root = await mkdtemp(path.join(tmpdir(), 'suite-usage-'));
  const file = path.join(root, 'claude.stream.jsonl');
  await writeFile(file, `${JSON.stringify({ type: 'system', subtype: 'init' })}\n`);

  const usage = await usageOfTranscript(file);

  assert.equal(usage.status, 'blocked');
  assert.equal(usage.costUsd, undefined);
  assert.match(usage.why, /no `result` line/u);
});

const LEDGER = [
  '2026-08-30T06:19:25.379Z brief ok cmd=0.6s gap=-',
  '2026-08-30T06:27:18.748Z derive ok cmd=0.6s gap=472.8s',
  '2026-08-30T06:28:07.386Z scaffold ok cmd=7.3s gap=5.8s',
  '2026-08-30T06:33:56.944Z verify fail cmd=12.3s gap=6.0s',
  '2026-08-30T06:35:02.638Z verify ok cmd=10.0s gap=0.1s',
].join('\n');

// The flow log's own span runs first command to last. The model turns before the first and
// after the last fall outside it — 6.7% to 15.5% of the wall clock across eight measured
// runs — so a report that takes the ledger for the run understates it by that much.
test('the pipeline summary names what the ledger span cannot see', () => {
  const wallMs = 2_515_000;
  const pipeline = pipelineOf(LEDGER, { wallMs });

  assert.equal(pipeline.status, 'pass');
  assert.equal(pipeline.stages, 5);
  assert.equal(pipeline.commandMs, 30_800);
  assert.ok(pipeline.ledgerSpanMs < wallMs);
  assert.equal(pipeline.outsideLedgerMs, wallMs - pipeline.ledgerSpanMs);
  assert.ok(pipeline.outsideLedgerMs > 0);
  // Rework is the run's second attempt at something, not its total.
  assert.deepEqual(pipeline.rework, [{ command: 'verify', calls: 2, repeats: 1 }]);
  assert.equal(pipeline.reworkCalls, 1);
  assert.equal(pipeline.failedCalls, 1);
});

test('a run with no ledger is blocked rather than timed as instantaneous', () => {
  assert.equal(pipelineOf('', { wallMs: 100 }).status, 'blocked');
  assert.equal(pipelineOf(null).commandMs, undefined);
});

test('a file written before the pipeline started is a copied template, not a patch', () => {
  const windows = commandWindows(LEDGER);
  const first = windows[0];

  // Calibration: over 1,568 files in eight real apps the only hit was
  // drizzle/migrations/.gitkeep, copied from the template with its original mtime.
  assert.equal(outsideWindows(first.from - 60_000, windows), false);
  // Inside a command window: this pipeline wrote it.
  assert.equal(outsideWindows(first.from + 100, windows), false);
  // Between two commands, after the pipeline began: something that is not this pipeline.
  assert.equal(outsideWindows(windows[1].from - 1_000, windows), true);
  assert.equal(outsideWindows(Date.now(), []), false);
});

// Three grant shapes in one corpus. A reader that knows only the enumerated one reports
// `grants: 0` for a contract whose sole role is authorised for everything.
test('permissions are counted from every shape the contract uses', () => {
  const entities = [{ name: 'A', fields: [] }, { name: 'B', fields: [] }, { name: 'C', fields: [] }];

  const enumerated = contractStats({ app: { entities, roles: { defaultRole: 'admin', roles: {
    admin: { label: 'Admin', entities: { A: { read: true, create: true, delete: false } } },
  } } } });
  assert.equal(enumerated.grants, 1);
  assert.equal(enumerated.grantedVerbs, 2);
  assert.equal(enumerated.wildcardRoles, 0);

  const wildcard = contractStats({ app: { entities, roles: { roles: { owner: { label: 'Owner', access: '*' } } } } });
  assert.equal(wildcard.roles, 1);
  assert.equal(wildcard.grants, 3, 'a wildcard grants every entity, and zero is the one answer it is not');
  assert.equal(wildcard.wildcardRoles, 1);

  // The same field is an array in other contracts this repo reads.
  const asArray = contractStats({ app: { entities, roles: { roles: [{ id: 'ops', entities: { A: { read: true } } }] } } });
  assert.equal(asArray.roles, 1);
  assert.equal(asArray.grants, 1);
  assert.deepEqual(roleEntries([{ name: 'x' }]).map(([name]) => name), ['x']);
});

// `app.stateMachines` is present and empty on every run in the corpus; the machines are on
// entity fields. Counting the declared-but-unused array reports zero state machines for a
// contract with twelve.
test('state machines are counted where the contract keeps them', () => {
  const stats = contractStats({ app: {
    stateMachines: [],
    entities: [{
      name: 'Order',
      fields: [
        { name: 'title', type: 'text' },
        { name: 'orderStatus', type: 'status', options: [{ value: 'a' }, { value: 'b' }, { value: 'c' }], transitions: [{ from: 'a', to: 'b' }, { from: 'b', to: 'c' }] },
      ],
    }],
    workflows: [{ id: 'w', steps: [{ id: 's1' }, { id: 's2' }], enabled: true }, { id: 'w2', steps: [], enabled: false }],
  } });

  assert.equal(stats.stateMachines, 1);
  assert.equal(stats.states, 3);
  assert.equal(stats.transitions, 2);
  assert.equal(stats.workflows, 2);
  assert.equal(stats.workflowSteps, 2);
  assert.equal(stats.workflowsDisabled, 1);
});

test('a missing contract is blocked, never a confident zero', () => {
  assert.equal(contractStats(null).status, 'blocked');
  assert.equal(contractStats({ app: {} }).status, 'blocked');
  assert.equal(contractStats(null).entities, undefined);
});

function run(overrides = {}) {
  return {
    label: 'prd-1',
    clocks: { wallMs: 1000 },
    usage: { status: 'pass', costUsd: 1, turns: 10 },
    pipeline: { status: 'pass', commandMs: 100, reworkCalls: 0 },
    contract: { status: 'pass', entities: 3, views: 4, actions: 1, stateMachines: 1, transitions: 2, workflows: 1, roles: 1, grants: 3 },
    acceptance: {
      verify: { status: 'pass', failing: [] },
      smoke: { status: 'pass' },
      judge: { status: 'pass', score: 95 },
    },
    waivers: { status: 'pass', gates: ['authorship', 'photographs', 'projection'] },
    handPatches: { status: 'pass', outsidePipeline: 0 },
    carried: [],
    provenance: { status: 'pass', build: '1.64.0+abc', problems: [] },
    ...overrides,
  };
}

test('an app that cannot name the Skill that generated it is not scored', () => {
  const unattributable = verdictOf(run({
    provenance: { status: 'fail', build: '1.64.0', problems: ['the generating Skill stamped no build id, so this app cannot be attributed to an arm'] },
  }));

  assert.equal(unattributable.scored, false);
  assert.equal(unattributable.status, 'blocked');
  assert.match(unattributable.reasons[0], /no build id/u);
});

test('an app generated by the other arm is not scored as this one', () => {
  const wrongArm = verdictOf(run({
    provenance: { status: 'fail', build: '1.64.0+aaa', problems: ['generated by 1.64.0+aaa, but the arm under test is 1.64.0+bbb'] },
  }));

  assert.equal(wrongArm.scored, false);
});

test('missing acceptance evidence blocks the run instead of passing it', () => {
  const noVerify = verdictOf(run({
    acceptance: { verify: { status: 'blocked', why: 'no .manus/verify-report.json' }, smoke: { status: 'pass' }, judge: { status: 'pass', score: 95 } },
  }));

  assert.equal(noVerify.scored, false);
  assert.match(noVerify.reasons.join(' '), /verify-report/u);
});

test('hand-made content blocks a score, in both of the shapes it takes', () => {
  const patched = verdictOf(run({ handPatches: { status: 'fail', outsidePipeline: 2 } }));
  assert.equal(patched.scored, false);
  assert.match(patched.reasons.join(' '), /outside every pipeline command/u);

  // The second shape: a file the pipeline itself copied back, so its timestamp is inside a
  // command window and the first detector is structurally blind to it.
  const carried = verdictOf(run({ carried: [{ kind: 'businessRulesRestored', file: 'server/manus-domain/business-rules.ts' }] }));
  assert.equal(carried.scored, false);
  assert.match(carried.reasons.join(' '), /carried across a --restart/u);
});

// A `preview` dev server outlives the command that started it. Caught on the corpus: one
// app reported two files written outside every command window, and the writer was its own
// `tsx server/_core/index.ts` from an hour earlier, still alive. Both outcomes stop the run
// from being scored; only one of them accuses somebody.
test('a live process under the app root makes the file times unattributable, not a patch', async () => {
  const appRoot = await mkdtemp(path.join(tmpdir(), 'suite-live-'));
  await mkdir(path.join(appRoot, 'server'), { recursive: true });
  const file = path.join(appRoot, 'server/demo-seed.ts');
  await writeFile(file, 'export const seed = [];\n');
  const afterEverything = new Date(commandWindows(LEDGER).at(-1).to + 3_600_000);
  await utimes(file, afterEverything, afterEverything);
  const windows = commandWindows(LEDGER);

  const quiet = await handPatchesOf(appRoot, windows, { processes: () => [] });
  assert.equal(quiet.status, 'fail');
  assert.equal(quiet.outsidePipeline, 1);
  assert.equal(quiet.liveProcesses, undefined);

  const watched = await handPatchesOf(appRoot, windows, { processes: () => [{ pid: 271_182 }, { pid: 271_198 }] });
  assert.equal(watched.status, 'blocked');
  assert.deepEqual(watched.liveProcesses, [271_182, 271_198]);
  assert.match(watched.why, /cannot be attributed/u);

  // A clean tree never pays for the process scan, and never reports one.
  await utimes(file, new Date(windows[2].from + 100), new Date(windows[2].from + 100));
  const clean = await handPatchesOf(appRoot, windows, { processes: () => { throw new Error('must not be called'); } });
  assert.equal(clean.status, 'pass');
});

// The third shape, and the only one visible from inside the app: a page scaffold wrote
// that a person rewrote in place, so it no longer renders through ViewRenderer. `verify`
// counts these report-only — right for a product, wrong for a run being scored as
// generated-from-scratch.
test('a page authored over the renderer is hand-made content too', () => {
  const authored = verdictOf(run({
    acceptance: {
      verify: { status: 'pass', failing: [], authoredPages: ['client/src/pages/landing.tsx'] },
      smoke: { status: 'pass' },
      judge: { status: 'pass', score: 95 },
    },
  }));

  assert.equal(authored.scored, false);
  assert.match(authored.reasons.join(' '), /no longer render through ViewRenderer/u);
  // A verdict from before that field existed must not read as "zero authored pages".
  assert.equal(verdictOf(run({
    acceptance: { verify: { status: 'pass', failing: [], authoredPages: null }, smoke: { status: 'pass' }, judge: { status: 'pass', score: 95 } },
  })).scored, true);
});

test('a clean run is scored, and a failing gate fails rather than blocks', () => {
  assert.equal(verdictOf(run()).status, 'pass');
  assert.equal(verdictOf(run()).scored, true);

  const failing = verdictOf(run({
    acceptance: { verify: { status: 'fail', failing: ['contract'] }, smoke: { status: 'pass' }, judge: { status: 'pass', score: 95 } },
  }));
  assert.equal(failing.status, 'fail');
  assert.equal(failing.scored, true, 'a real failure is evidence; only missing evidence blocks');
  assert.deepEqual(failing.failing, ['verify']);
});

function suite(runs, suiteRoot = '/tmp/suite') {
  const scored = runs.map(entry => ({ ...entry, verdict: verdictOf(entry) }));
  return { suiteRoot, runs: scored, totals: { runs: scored.length, scored: scored.filter(r => r.verdict.scored).length } };
}

// A suite missing one lane would otherwise pair every run after it against the wrong PRD.
test('lanes are joined by label, not by position', () => {
  const baseline = suite([
    run({ label: 'prd-1', acceptance: { verify: { status: 'pass', failing: [] }, smoke: { status: 'pass' }, judge: { status: 'pass', score: 90 } } }),
    run({ label: 'prd-2', acceptance: { verify: { status: 'pass', failing: [] }, smoke: { status: 'pass' }, judge: { status: 'pass', score: 91 } } }),
    run({ label: 'prd-3', acceptance: { verify: { status: 'pass', failing: [] }, smoke: { status: 'pass' }, judge: { status: 'pass', score: 92 } } }),
  ]);
  const candidate = suite([
    run({ label: 'prd-2', acceptance: { verify: { status: 'pass', failing: [] }, smoke: { status: 'pass' }, judge: { status: 'pass', score: 95 } } }),
    run({ label: 'prd-3', acceptance: { verify: { status: 'pass', failing: [] }, smoke: { status: 'pass' }, judge: { status: 'pass', score: 92 } } }),
    run({ label: 'prd-9', acceptance: { verify: { status: 'pass', failing: [] }, smoke: { status: 'pass' }, judge: { status: 'pass', score: 99 } } }),
  ]);

  const comparison = compareSuites(baseline, candidate);
  const byLabel = new Map(comparison.lanes.map(lane => [lane.label, lane]));

  assert.equal(byLabel.get('prd-2').judge.change, 4);
  assert.equal(byLabel.get('prd-3').judge.change, 0);
  assert.equal(byLabel.get('prd-9').status, 'blocked');
  assert.match(byLabel.get('prd-9').why, /no baseline run/u);
  // ANTI_OVERFIT rule 7 wants three different PRDs; two comparable lanes cannot carry a
  // no-regression claim, so the comparison says so instead of reporting a clean pass.
  assert.equal(comparison.comparable, 2);
  assert.equal(comparison.status, 'blocked');
  assert.match(comparison.why, /at least 3 different PRDs/u);
});

test('a lane that lost a gate or a judge score is reported as a regression', () => {
  const lanes = ['prd-1', 'prd-2', 'prd-3'];
  const baseline = suite(lanes.map(label => run({ label })));
  const candidate = suite(lanes.map((label, index) => run({
    label,
    acceptance: {
      verify: { status: index === 0 ? 'fail' : 'pass', failing: index === 0 ? ['contract'] : [] },
      smoke: { status: 'pass' },
      judge: { status: 'pass', score: index === 1 ? 90 : 95 },
    },
  })));

  const comparison = compareSuites(baseline, candidate);

  assert.deepEqual(comparison.regressed.sort(), ['prd-1', 'prd-2']);
  assert.equal(comparison.status, 'fail');
  const lane = comparison.lanes.find(entry => entry.label === 'prd-1');
  assert.deepEqual(lane.verifyFailing.added, ['contract']);
});

// Measured against a real app: a second `verify` returned `status: "ok"` with 6 results in
// 1.3 seconds where the first had run 26 in 15 — the rest came out of the gate baseline.
// A reader counting `results` sees a run that lost 20 gates; a reader trusting `ok` sees a
// full pass. Neither is what happened.
test('a replayed verify reports what it recomputed and what it carried', async () => {
  const appRoot = await mkdtemp(path.join(tmpdir(), 'suite-replay-'));
  await mkdir(path.join(appRoot, '.manus'), { recursive: true });
  await writeFile(path.join(appRoot, '.manus/gate-baseline.json'), JSON.stringify({
    static: { results: [
      { gate: 'typecheck', status: 'pass' },
      { gate: 'build', status: 'pass' },
      { gate: 'projection', status: 'fail' },
      { gate: 'seeding', status: 'fail' },
    ] },
  }));
  await writeFile(path.join(appRoot, '.manus/verify-report.json'), JSON.stringify({
    schemaVersion: 1, command: 'verify', status: 'ok', generatedBy: '1.64.0+aaa', checkedBy: '1.64.0+aaa',
    verdict: {
      status: 'ok',
      staticReused: 'nothing changed since the last verify',
      // The gate that was recomputed now passes; the baseline still records it failing.
      results: [{ gate: 'seeding', status: 'pass' }],
    },
  }));

  const acceptance = await acceptanceOf(appRoot);

  assert.equal(acceptance.verify.gates, 4, 'the carried gates are coverage, not absence');
  assert.equal(acceptance.verify.gatesRecomputed, 1);
  assert.equal(acceptance.verify.replayed, true);
  // This run's answer wins over the recorded one for the gate it recomputed.
  assert.deepEqual(acceptance.verify.failing, ['projection']);
});

test('a replay across two builds is not scored as this arm\'s result', () => {
  const sameBuild = verdictOf(run({
    acceptance: {
      verify: { status: 'pass', failing: [], replayed: true, gates: 26, gatesRecomputed: 6, generatedBy: '1.64.0+aaa', checkedBy: '1.64.0+aaa' },
      smoke: { status: 'pass' },
      judge: { status: 'pass', score: 95 },
    },
  }));
  assert.equal(sameBuild.scored, true, 'a replay inside one run is how verify is meant to work');

  const acrossBuilds = verdictOf(run({
    acceptance: {
      verify: { status: 'pass', failing: [], replayed: true, gates: 26, gatesRecomputed: 6, generatedBy: '1.64.0+aaa', checkedBy: '1.64.0+bbb' },
      smoke: { status: 'pass' },
      judge: { status: 'pass', score: 95 },
    },
  }));
  assert.equal(acrossBuilds.scored, false);
  assert.match(acrossBuilds.reasons.join(' '), /reused 20 recorded gate/u);
});

// End to end over a directory, because every part above is a pure function and the thing
// that actually breaks is a path that moved.
test('a run directory on disk collects into a verdict', async () => {
  const suiteRoot = await mkdtemp(path.join(tmpdir(), 'suite-e2e-'));
  const runDir = path.join(suiteRoot, 'prd-1');
  const appRoot = path.join(runDir, 'app/generated-app');
  await mkdir(path.join(appRoot, '.manus'), { recursive: true });
  await mkdir(path.join(appRoot, 'industry'), { recursive: true });
  await mkdir(path.join(appRoot, 'client/src'), { recursive: true });
  await mkdir(path.join(runDir, 'app/forge'), { recursive: true });
  await writeFile(path.join(runDir, 'started-at.txt'), '2026-08-30T06:18:51Z\n');
  await writeFile(path.join(runDir, 'finished-at.txt'), '2026-08-30T07:00:46Z\n');
  await writeFile(path.join(runDir, 'exit-code.txt'), '0\n');
  await writeFile(path.join(runDir, 'app/forge/nocode-flow.log'), `${LEDGER}\n`);
  await writeFile(path.join(appRoot, '.manus/skill-build.json'), JSON.stringify({
    schemaVersion: 1, name: 'dajago-app-template', version: '1.64.0', build: 'abc123abc123', source: 'source-checkout', commit: 'abc123abc123'.repeat(3) + 'abcd', dirty: false,
  }));
  await writeFile(path.join(appRoot, '.manus/verify-report.json'), JSON.stringify({
    schemaVersion: 1, command: 'verify', recordedAt: '2026-08-30T06:40:00Z', status: 'ok',
    verdict: { status: 'ok', results: [{ gate: 'typecheck', status: 'pass' }, { gate: 'build', status: 'pass' }] },
  }));
  await writeFile(path.join(appRoot, '.manus/smoke-report.json'), JSON.stringify({
    schemaVersion: 1, command: 'smoke', recordedAt: '2026-08-30T06:41:00Z', status: 'ok',
    verdict: { status: 'ok', flows: [{ status: 'ok' }, { status: 'ok' }], unreached: 3 },
  }));
  await writeFile(path.join(appRoot, '.manus/visual-judge.json'), JSON.stringify({
    status: 'ok', score: 96, views: [{ viewId: 'a', viewport: 'desktop', score: 96 }], worst: [],
  }));
  await writeFile(path.join(appRoot, '.manus/waived-findings.json'), JSON.stringify({
    schemaVersion: 1, waived: [{ gate: 'projection', status: 'fail' }],
  }));
  await writeFile(path.join(appRoot, 'industry/final-app-definition.json'), JSON.stringify({
    app: { entities: [{ name: 'A', fields: [] }], views: [], navigation: [], actions: [], workflows: [], roles: { roles: { owner: { access: '*' } } } },
  }));
  // Every scanned file has to sit inside a command window, or the collector is right to
  // report it: a source file whose mtime is after the last command is exactly the patch
  // this gate exists to find, and a fixture that leaves one there is testing the wrong thing.
  const written = new Date(commandWindows(LEDGER)[2].from + 500);
  const inWindow = path.join(appRoot, 'client/src/contract.ts');
  await writeFile(inWindow, 'export const CONTRACT = {};\n');
  for (const file of [inWindow, path.join(appRoot, 'industry/final-app-definition.json')]) {
    await utimes(file, written, written);
  }
  await writeFile(path.join(runDir, 'claude.stream.jsonl'), `${JSON.stringify({
    type: 'result', subtype: 'success', is_error: false, num_turns: 5, total_cost_usd: 1.5,
    duration_ms: 2_513_629, usage: { output_tokens: 10 }, modelUsage: {}, permission_denials: [],
  })}\n`);

  const collected = await collectRun(runDir, { expectBuild: '1.64.0+abc123abc123' });

  assert.equal(collected.provenance.status, 'pass');
  assert.equal(collected.acceptance.verify.status, 'pass');
  assert.equal(collected.acceptance.verify.gates, 2);
  assert.equal(collected.acceptance.smoke.unreached, 3);
  assert.equal(collected.acceptance.judge.score, 96);
  assert.equal(collected.contract.grants, 1, 'the wildcard role is granted the one entity');
  assert.equal(collected.handPatches.outsidePipeline, 0);
  assert.deepEqual(collected.waivers.gates, ['projection']);
  assert.equal(collected.verdict.scored, true, JSON.stringify(collected.verdict.reasons));

  // The same directory against the other arm's build id is refused rather than scored.
  const otherArm = await collectRun(runDir, { expectBuild: '1.64.0+deadbeefdead' });
  assert.equal(otherArm.verdict.scored, false);
  assert.match(otherArm.verdict.reasons.join(' '), /arm under test/u);
});

// The gates `verify` waives are a property of the Skill, not of a request: measured across
// the eight-run suite the same three appear in 8/8. A run that waives a fourth has loosened
// a gate rather than passed it, and no single run can be read to know that.
function waiving(label, gates) {
  return { label, waivers: { status: 'pass', gates }, verdict: { status: 'pass', scored: true, reasons: [] } };
}

test('a run that waives a gate its peers do not is not scored', () => {
  const usual = ['authorship', 'photographs', 'projection'];
  const runs = applyWaiverDivergence([
    waiving('prd-1', usual), waiving('prd-2', usual), waiving('prd-3', usual),
    waiving('prd-4', [...usual, 'seeding']),
  ]);

  assert.equal(runs[0].verdict.scored, true);
  assert.equal(runs[0].waivers.divergedFromSuite, null);
  assert.equal(runs[3].verdict.scored, false);
  assert.deepEqual(runs[3].waivers.divergedFromSuite.extra, ['seeding']);
  assert.match(runs[3].verdict.reasons.join(' '), /no other run in this suite waives/u);
});

// A gate that skipped where its peers failed is a difference worth seeing and not a
// loosening — it is reported without blocking, because the app may simply not have the
// thing that gate checks.
test('waiving fewer gates than the suite is reported, not punished', () => {
  const runs = applyWaiverDivergence([
    waiving('prd-1', ['authorship', 'photographs', 'projection']),
    waiving('prd-2', ['authorship', 'photographs', 'projection']),
    waiving('prd-3', ['authorship', 'photographs', 'projection']),
    waiving('prd-4', ['authorship', 'projection']),
  ]);

  assert.deepEqual(runs[3].waivers.divergedFromSuite, { extra: [], missing: ['photographs'] });
  assert.equal(runs[3].verdict.scored, true);
});

// Two runs cannot establish what the suite's usual waiver set is.
test('a suite too small to have a usual waiver set makes no claim about one', () => {
  const runs = applyWaiverDivergence([
    waiving('prd-1', ['authorship']), waiving('prd-2', ['authorship', 'seeding']),
  ]);

  assert.equal(runs[1].waivers.divergedFromSuite, undefined);
  assert.equal(runs[1].verdict.scored, true);
});
