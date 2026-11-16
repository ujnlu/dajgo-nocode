#!/usr/bin/env node
// The 8-PRD acceptance gate: read a whole evaluation suite off disk and say, per run,
// what it cost and what it actually passed — then diff two suites arm against arm.
//
// This exists because of what the first 8-PRD run left behind. Eight runs, 41–76 minutes
// of wall clock each, $161.77 of Claude usage, and the only machine-readable statement of
// what any of them verified was a `judge` report. `verify` and `smoke` wrote nothing;
// their verdicts survived only inside 6–14 MB transcripts and the summary each run then
// wrote about itself in Chinese prose. Scoring off that prose is the one thing
// ANTI_OVERFIT.md forbids ("最终评分只读取候选 Skill 重新生成的 App"), so this reads
// artefacts and nothing else. Where an artefact is missing the dimension is `blocked` —
// bench/rubric.mjs states the rule and the reason, and it holds here unchanged: absence
// of findings is not evidence of absence.
//
// Three questions it is built to answer that nothing else could:
//
//   1. WHICH SKILL PRODUCED THIS. `.manus/skill-build.json` recorded
//      `{"build":null,"source":"source-checkout"}` in 8/8 apps — the same string for
//      every tree, so a baseline arm and a candidate arm were indistinguishable from
//      their own output. With the commit now stamped, `--expect-build` refuses to score
//      an app the arm under test did not generate, and a `dirty` tree is reported as
//      unreproducible rather than quietly scored.
//   2. WHAT THE RUN COST. Three clocks disagree by construction and each is wrong alone:
//      the flow log's own span drops the model turns before the first command and after
//      the last (measured: 6.7%–15.5% of the wall clock), `/usr/bin/time` measures the
//      whole `claude` process including its idle, and the transcript's `duration_ms`
//      measures the agent. All three are reported and their spread is a finding.
//   3. WHAT WAS HAND-MADE. A file the pipeline never wrote, and a file the pipeline
//      carried back from a `--restart` because a person authored it — two different
//      shapes, and only the first is visible in a timestamp.
//
// Usage:
//   node bench/suite.mjs collect --suite /tmp/nocode-prd8 [--out FILE] [--expect-build ID]
//                                [--skill REPO] [--json]
//   node bench/suite.mjs compare --baseline A --candidate B [--out FILE]
//        (A and B are either suite roots or files written by `collect`)
import { createReadStream } from 'node:fs';
import { readFile, readdir, stat, writeFile } from 'node:fs/promises';
import { createInterface } from 'node:readline';
import path from 'node:path';
import process from 'node:process';
import { fileURLToPath } from 'node:url';

import { processesUnder } from './harness.mjs';
import { parseLedger, summarize } from '../packages/nocode/scripts/flow-log.mjs';

const HERE = path.dirname(fileURLToPath(import.meta.url));
const REPO = path.resolve(HERE, '..');

const PASS = 'pass';
const FAIL = 'fail';
const BLOCKED = 'blocked';

function arg(flag, fallback = null) {
  const index = process.argv.indexOf(flag);
  return index === -1 ? fallback : process.argv[index + 1];
}

async function readJson(file) {
  try { return JSON.parse(await readFile(file, 'utf8')); } catch { return null; }
}

async function readText(file) {
  try { return await readFile(file, 'utf8'); } catch { return null; }
}

async function exists(file) {
  try { await stat(file); return true; } catch { return false; }
}

// ── 1. clocks ────────────────────────────────────────────────────────────────────────
//
// `/usr/bin/time -v` prints `h:mm:ss` or `m:ss.ff`. Parsed rather than regexed for a
// number, because `1:15:44` and `41:55.27` are the same field in two shapes and reading
// the second as hours is a 60× error that still looks like a plausible benchmark.
export function elapsedMs(text) {
  // The label itself contains three colons (`time (h:mm:ss or m:ss):`), so the separator
  // has to be found by what follows it rather than by being the first one on the line.
  const line = /Elapsed \(wall clock\)[^\n]*?:\s*(\d+(?::\d+)*(?:\.\d+)?)/u.exec(String(text ?? ''));
  if (!line) return null;
  const parts = line[1].split(':').map(Number);
  if (parts.some(part => !Number.isFinite(part))) return null;
  const seconds = parts.length === 3
    ? parts[0] * 3600 + parts[1] * 60 + parts[2]
    : parts.length === 2 ? parts[0] * 60 + parts[1] : parts[0];
  return Math.round(seconds * 1000);
}

export function clocksOf({ startedAt, finishedAt, processTime, agentMs }) {
  const started = Date.parse(String(startedAt ?? '').trim());
  const finished = Date.parse(String(finishedAt ?? '').trim());
  const wallMs = Number.isFinite(started) && Number.isFinite(finished) ? finished - started : null;
  const timedMs = elapsedMs(processTime);
  const clocks = { wallMs, timedMs, agentMs: Number.isFinite(agentMs) ? agentMs : null, startedAt: started || null };
  const readings = [wallMs, timedMs, agentMs].filter(value => Number.isFinite(value) && value > 0);
  if (readings.length < 2) return { ...clocks, spreadMs: null, spreadPct: null };
  const spreadMs = Math.max(...readings) - Math.min(...readings);
  return { ...clocks, spreadMs, spreadPct: Number((spreadMs / Math.max(...readings) * 100).toFixed(1)) };
}

// ── 2. usage ─────────────────────────────────────────────────────────────────────────
//
// The transcript's one `result` line, and only it. `--include-partial-messages` writes a
// `usage` block on every `message_start` and `message_delta`, so a scan that sums every
// `"usage"` it sees over-counts by the number of streamed chunks — measured on one run:
// 1,701 `stream_event` lines against 54 assistant messages and a single total. The
// `result` line is the totalled record the CLI itself writes; nothing else is a total.
//
// Tool calls are counted for a separate reason: they are the only place a run's own
// scripts announce themselves. A `Bash` heredoc writing a file is invisible to a
// Write/Edit scan — on one measured run the model made 125 Bash calls and zero Write or
// Edit calls, so a transcript-based patch detector reading tool names alone reported a
// clean run for a run that hand-wrote a seeder.
export async function usageOfTranscript(file) {
  let result = null;
  const tools = {};
  let assistantTurns = 0;
  let lines = 0;
  const stream = createReadStream(file, { encoding: 'utf8' });
  const reader = createInterface({ input: stream, crlfDelay: Infinity });
  for await (const line of reader) {
    lines += 1;
    // Cheap prefilter: most lines are streamed partials and parsing all of them costs
    // seconds per run for nothing.
    const isResult = line.includes('"type":"result"');
    const isTool = line.includes('"tool_use"');
    if (!isResult && !isTool) continue;
    let parsed;
    try { parsed = JSON.parse(line); } catch { continue; }
    if (parsed?.type === 'result') { result = parsed; continue; }
    if (parsed?.type !== 'assistant') continue;
    const content = parsed?.message?.content;
    if (!Array.isArray(content)) continue;
    let counted = false;
    for (const block of content) {
      if (block?.type !== 'tool_use') continue;
      tools[block.name] = (tools[block.name] ?? 0) + 1;
      counted = true;
    }
    if (counted) assistantTurns += 1;
  }
  if (!result) {
    return {
      status: BLOCKED,
      why: 'the transcript carries no `result` line — the run was killed, or the stream was truncated',
      transcriptLines: lines,
      tools,
    };
  }
  const usage = result.usage ?? {};
  return {
    status: result.is_error ? FAIL : PASS,
    transcriptLines: lines,
    turns: result.num_turns ?? null,
    costUsd: Number.isFinite(result.total_cost_usd) ? Number(result.total_cost_usd.toFixed(2)) : null,
    agentMs: result.duration_ms ?? null,
    apiMs: result.duration_api_ms ?? null,
    outputTokens: usage.output_tokens ?? null,
    thinkingTokens: usage.output_tokens_details?.thinking_tokens ?? null,
    cacheReadTokens: usage.cache_read_input_tokens ?? null,
    cacheCreationTokens: usage.cache_creation_input_tokens ?? null,
    models: Object.keys(result.modelUsage ?? {}),
    permissionDenials: (result.permission_denials ?? []).length,
    subtype: result.subtype ?? null,
    toolCalls: tools,
  };
}

// ── 3. pipeline ──────────────────────────────────────────────────────────────────────
//
// `summarize()` from the skill's own flow log, plus the two things it does not claim to
// answer. Its `totalMs` spans first command to last, so the model turns on either side of
// the pipeline fall outside it; charged against the run's real wall clock they were
// 6.7%–15.5% of it across eight measured runs. And a stage repeated is the run's rework:
// six `redomain`s and nine `verify`s is a different run from one of each at the same
// total.
export function pipelineOf(text, { wallMs = null } = {}) {
  const stages = parseLedger(text ?? '');
  if (stages.length === 0) {
    return { status: BLOCKED, why: 'no forge/nocode-flow.log — this run left no pipeline ledger' };
  }
  const summary = summarize(stages);
  const counts = {};
  for (const stage of stages) counts[stage.command] = (counts[stage.command] ?? 0) + 1;
  const rework = Object.entries(counts)
    .filter(([, count]) => count > 1)
    .map(([command, count]) => ({ command, calls: count, repeats: count - 1 }))
    .sort((a, b) => b.repeats - a.repeats);
  const outsideMs = Number.isFinite(wallMs) && wallMs > 0 ? Math.max(0, wallMs - summary.totalMs) : null;
  return {
    status: PASS,
    stages: summary.stages,
    commandMs: summary.commandMs,
    betweenMs: summary.betweenMs,
    ledgerSpanMs: summary.totalMs,
    // What the ledger cannot see: everything before the first command and after the last.
    outsideLedgerMs: outsideMs,
    commandShareOfWallPct: Number.isFinite(wallMs) && wallMs > 0
      ? Number((summary.commandMs / wallMs * 100).toFixed(1))
      : null,
    failedCalls: summary.failed,
    calls: counts,
    rework,
    reworkCalls: rework.reduce((total, entry) => total + entry.repeats, 0),
  };
}

// The windows in which a pipeline command was running. A file written outside all of them
// was written by something that is not this pipeline. Tolerance absorbs the ledger's
// one-decimal seconds and any flush that lands just after a command returns.
export function commandWindows(text, { toleranceMs = 2000 } = {}) {
  return parseLedger(text ?? '')
    .map(stage => ({ from: stage.endedAt - stage.ms - toleranceMs, to: stage.endedAt + toleranceMs }))
    .sort((a, b) => a.from - b.from);
}

// ── 4. acceptance ────────────────────────────────────────────────────────────────────
//
// Read the report each command now writes. A run made before that instrumentation existed
// has no report, and says so: `blocked`, with the reason, never `pass`.
const JUDGE_REPORT = '.manus/visual-judge.json';

export async function acceptanceOf(appRoot) {
  const out = {};
  for (const command of ['verify', 'smoke']) {
    const report = await readJson(path.join(appRoot, '.manus', `${command}-report.json`));
    if (!report) {
      out[command] = {
        status: BLOCKED,
        why: `no .manus/${command}-report.json — this run predates the acceptance ledger, `
          + `so its ${command} verdict exists only in the transcript`,
      };
      continue;
    }
    out[command] = {
      status: report.status === 'ok' ? PASS : report.status === 'skip' ? BLOCKED : FAIL,
      reported: report.status ?? null,
      recordedAt: report.recordedAt ?? null,
      generatedBy: report.generatedBy ?? null,
      checkedBy: report.checkedBy ?? null,
      ...summariseVerdict(command, report.verdict, command === 'verify' ? await readJson(path.join(appRoot, GATE_BASELINE)) : null),
    };
  }
  const judge = await readJson(path.join(appRoot, JUDGE_REPORT));
  out.judge = judge
    ? {
      status: judge.status === 'ok' ? PASS : judge.status === 'blocked' ? BLOCKED : FAIL,
      score: judge.score ?? null,
      byDimension: judge.byDimension ?? null,
      views: Array.isArray(judge.views) ? judge.views.length : null,
      viewports: [...new Set((judge.views ?? []).map(view => view.viewport))].sort(),
      worst: (judge.worst ?? []).slice(0, 3),
    }
    : { status: BLOCKED, why: `no ${JUDGE_REPORT}` };
  return out;
}

// `verify` reuses a gate whose inputs have not changed and prints only the ones it
// recomputed. Measured against a real app: a second `verify` returned `status: "ok"` with
// **6** results in 1.3 seconds, where the first had run 26 in 15 — the other 20 came out of
// `.manus/gate-baseline.json`. A reader counting `results` sees a run that lost 20 gates,
// and a reader trusting `ok` sees a full pass. Neither is what happened, so both the
// recomputed count and the carried one are reported, and the replay is named.
const GATE_BASELINE = '.manus/gate-baseline.json';

function summariseVerdict(command, verdict, gateBaseline = null) {
  if (!verdict || typeof verdict !== 'object') return {};
  if (command === 'verify') {
    const fresh = Array.isArray(verdict.gates) ? verdict.gates : Array.isArray(verdict.results) ? verdict.results : [];
    const carried = Array.isArray(gateBaseline?.static?.results) ? gateBaseline.static.results : [];
    const byGate = new Map();
    // The recorded results first, then this run's over the top of them: a gate recomputed
    // now is the current answer, and one only in the baseline is the carried answer.
    for (const gate of [...carried, ...fresh]) {
      const name = gate?.gate ?? gate?.name;
      if (name) byGate.set(name, gate);
    }
    const gates = [...byGate.values()];
    const tally = {};
    for (const gate of gates) tally[gate?.status ?? 'unknown'] = (tally[gate?.status ?? 'unknown'] ?? 0) + 1;
    return {
      gates: gates.length,
      gatesRecomputed: fresh.length,
      // A replay is not a fresh pass. The gates it carried were computed against whatever
      // the app was the last time they ran, which is a different build whenever the arm is.
      replayed: Boolean(verdict.staticReused) || fresh.length < gates.length,
      gateStatus: tally,
      failing: gates.filter(gate => gate?.status === 'fail').map(gate => gate.gate ?? gate.name).sort(),
      browserQa: verdict.browserQa?.status ?? null,
      // The third shape of hand-made content, and the only one visible from inside the
      // app: a page `scaffold` wrote that a person then rewrote in place, so it no longer
      // renders through ViewRenderer. `verify` counts these report-only, which is right
      // for a product — a landing page sometimes has to be authored. It is not right for
      // an acceptance run whose whole premise is that the candidate Skill generated what
      // is being scored. Read defensively: older verdicts have no `capabilities.authored`.
      authoredPages: Array.isArray(verdict.capabilities?.authored) ? verdict.capabilities.authored : null,
    };
  }
  const flows = Array.isArray(verdict.flows) ? verdict.flows : [];
  return {
    flows: flows.length,
    flowsPassed: flows.filter(flow => flow?.status === 'ok' || flow?.status === 'pass').length,
    // A pass over two of a contract's forty flows is not the same evidence as a pass over
    // all forty, and only the command knows how many it did not reach.
    unreached: verdict.unreached ?? verdict.notReached ?? null,
  };
}

// The waiver set. `verify` waives a fixed set of forge gates that this renderer answers
// differently, and writes them verbatim. That set is a property of the Skill, so it is
// the same on every run — measured: identical three gates across all 8. A run whose
// waiver set differs from every other run's is the shape ANTI_OVERFIT rule 3 names, and
// the only way to see it is to compare runs, which is what `compare` does with this.
export async function waiversOf(appRoot) {
  const report = await readJson(path.join(appRoot, '.manus/waived-findings.json'));
  if (!report) return { status: BLOCKED, why: 'no .manus/waived-findings.json' };
  const waived = Array.isArray(report.waived) ? report.waived : [];
  return {
    status: PASS,
    count: waived.length,
    gates: waived.map(entry => entry.gate).filter(Boolean).sort(),
    failing: waived.filter(entry => entry.status === 'fail').map(entry => entry.gate).sort(),
  };
}

// ── 5. contract ──────────────────────────────────────────────────────────────────────
//
// State machines, workflows and permissions, counted where this contract actually keeps
// them. Two traps, both hit while writing this: `app.stateMachines` is present and empty
// on every measured run — the machines live on entity fields of `type: "status"` with
// their own `transitions` — and `app.roles.roles` is a **map** here and an array
// elsewhere, so an array-only reader reports zero grants for a fully authorised contract.
// Both would have reported a confident 0, which is why a missing contract is `blocked`
// and a present one is counted from both shapes.
export function roleEntries(roles) {
  const source = roles?.roles ?? roles;
  if (Array.isArray(source)) {
    return source.map(role => [role?.id ?? role?.name ?? role?.role ?? '', role]).filter(([name]) => name);
  }
  if (source && typeof source === 'object') return Object.entries(source);
  return [];
}

export function contractStats(contract) {
  const app = contract?.app ?? contract;
  if (!app || typeof app !== 'object' || !Array.isArray(app.entities)) {
    return { status: BLOCKED, why: 'no industry/final-app-definition.json with an `app.entities` array' };
  }
  const entities = app.entities;
  const machines = [];
  for (const entity of entities) {
    for (const field of entity.fields ?? []) {
      const transitions = Array.isArray(field.transitions) ? field.transitions : [];
      if (transitions.length === 0 && field.type !== 'status') continue;
      if (transitions.length === 0) continue;
      machines.push({
        entity: entity.name,
        field: field.name,
        states: (field.options ?? []).length,
        transitions: transitions.length,
      });
    }
  }
  const workflows = Array.isArray(app.workflows) ? app.workflows : [];
  const roles = roleEntries(app.roles);
  // Three grant shapes, and the one that reads as zero is the one that grants the most.
  // Measured over the suite: 19 of 22 roles enumerate `entities`, 3 write `access: "*"`,
  // and a counter that knows only the first reported `grants: 0` for a contract whose
  // sole role is authorised for everything. Wildcards are counted at their real weight
  // and reported separately, because "every entity" and "these nine entities" are
  // different facts even when the number matches.
  const VERBS = ['read', 'create', 'update', 'delete', 'actions', 'transitions'];
  let grants = 0;
  let verbs = 0;
  let wildcardRoles = 0;
  for (const [, definition] of roles) {
    if (definition?.access === '*') {
      wildcardRoles += 1;
      grants += entities.length;
      verbs += entities.length * VERBS.length;
      continue;
    }
    const scoped = definition?.entities ?? definition?.permissions ?? {};
    for (const [, permission] of Object.entries(scoped)) {
      grants += 1;
      if (permission && typeof permission === 'object') {
        verbs += Object.values(permission).filter(Boolean).length;
      } else if (permission === '*' || permission === true) {
        verbs += VERBS.length;
      }
    }
  }
  return {
    status: PASS,
    entities: entities.length,
    fields: entities.reduce((total, entity) => total + (entity.fields ?? []).length, 0),
    relationships: (app.relationships ?? []).length,
    views: (app.views ?? []).length,
    navigation: (app.navigation ?? []).length,
    actions: (app.actions ?? []).length,
    // Declared elsewhere than `app.stateMachines`, which is empty on every run measured.
    stateMachines: machines.length,
    states: machines.reduce((total, machine) => total + machine.states, 0),
    transitions: machines.reduce((total, machine) => total + machine.transitions, 0),
    workflows: workflows.length,
    workflowSteps: workflows.reduce((total, workflow) => total + (workflow.steps ?? []).length, 0),
    workflowsDisabled: workflows.filter(workflow => workflow.enabled === false).length,
    roles: roles.length,
    defaultRole: app.roles?.defaultRole ?? null,
    grants,
    grantedVerbs: verbs,
    wildcardRoles,
    rules: (app.rules?.validation ?? []).length + (app.rules?.automation ?? []).length,
  };
}

// ── 6. provenance ────────────────────────────────────────────────────────────────────
export async function provenanceOf(appRoot, { expectBuild = null } = {}) {
  const record = await readJson(path.join(appRoot, '.manus/skill-build.json'));
  if (!record?.version) {
    return { status: BLOCKED, why: 'no .manus/skill-build.json — nothing says which Skill generated this app' };
  }
  const build = record.build ? `${record.version}+${record.build}` : String(record.version);
  const problems = [];
  if (!record.build) {
    problems.push('the generating Skill stamped no build id, so this app cannot be attributed to an arm');
  }
  if (record.dirty === true) {
    problems.push('the generating Skill tree had uncommitted changes, so this run cannot be regenerated from its own record');
  }
  if (expectBuild && build !== expectBuild) {
    problems.push(`generated by ${build}, but the arm under test is ${expectBuild}`);
  }
  return {
    status: problems.length === 0 ? PASS : FAIL,
    build,
    source: record.source ?? null,
    commit: record.commit ?? null,
    dirty: record.dirty ?? null,
    problems,
  };
}

// ── 7. hand-made content ─────────────────────────────────────────────────────────────
//
// Two detectors, because there are two shapes and neither sees the other's.
//
// (a) A file whose mtime falls in none of the pipeline's command windows was written by
//     something else. Calibrated over the eight runs: 1,568 files scanned, and the only
//     hit was `drizzle/migrations/.gitkeep`, a template file copied with its original
//     mtime from **before the run started**. That is the rule rather than the filename —
//     nothing written before the first command can be a patch on what the first command
//     produced — so the floor is the first window, not an exclusion list.
//
// (b) A file the pipeline itself carried back. `scaffold --restart` restores
//     hand-authored files over the fresh scaffold and names them in its verdict, so their
//     timestamps land inside a command window and (a) is structurally blind to them. On
//     one measured run the run root held a `business-rules.keep.ts` byte-identical to the
//     app's `server/manus-domain/business-rules.ts` — hand-authored, carried across seven
//     restarts, and invisible to every timestamp in the run.
const SCAN_ROOTS = ['client/src', 'server', 'shared', 'industry', 'drizzle'];
const SKIP_DIRS = new Set(['node_modules', 'dist', '.data', '.manus-logs', '.vite', 'coverage', '.git', '__pycache__']);
// Written continuously by a `preview` dev server that outlives the command that started
// it, so their timestamps say nothing about who authored them.
const RUNTIME_FILE = /\.(?:log|db|sqlite3?|png|jpe?g|webp)$/u;

async function* sourceFiles(appRoot) {
  for (const base of SCAN_ROOTS) {
    const root = path.join(appRoot, base);
    if (!await exists(root)) continue;
    const stack = [root];
    while (stack.length > 0) {
      const dir = stack.pop();
      let entries;
      try { entries = await readdir(dir, { withFileTypes: true }); } catch { continue; }
      for (const entry of entries) {
        if (entry.isDirectory()) {
          if (!SKIP_DIRS.has(entry.name)) stack.push(path.join(dir, entry.name));
          continue;
        }
        if (!entry.isFile() || RUNTIME_FILE.test(entry.name)) continue;
        yield path.join(dir, entry.name);
      }
    }
  }
}

export function outsideWindows(mtimeMs, windows) {
  if (windows.length === 0) return false;
  // Before the pipeline started is a copied template, not a patch on its output.
  if (mtimeMs < windows[0].from) return false;
  return !windows.some(window => mtimeMs >= window.from && mtimeMs <= window.to);
}

export async function handPatchesOf(appRoot, windows, { processes = processesUnder } = {}) {
  if (windows.length === 0) {
    return { status: BLOCKED, why: 'no pipeline ledger, so no command windows to test file times against' };
  }
  const files = [];
  let scanned = 0;
  for await (const file of sourceFiles(appRoot)) {
    let info;
    try { info = await stat(file); } catch { continue; }
    scanned += 1;
    if (outsideWindows(info.mtimeMs, windows)) {
      files.push({ file: path.relative(appRoot, file), at: new Date(info.mtimeMs).toISOString() });
    }
  }
  // A `preview` dev server outlives the command that started it and keeps regenerating
  // the files it owns. Caught on this corpus: one run's app reported two files written
  // outside every command window, and the writer was its own `tsx server/_core/index.ts`
  // from an hour earlier, still alive, still watching. With a live writer under the root
  // the timestamps cannot be attributed to a person — so this is `blocked`, not `fail`.
  // Both stop the run from being scored; only one of them accuses somebody.
  const live = files.length === 0 ? [] : processes(appRoot);
  return {
    status: files.length === 0 ? PASS : live.length > 0 ? BLOCKED : FAIL,
    scanned,
    outsidePipeline: files.length,
    ...(live.length > 0
      ? {
        liveProcesses: live.map(entry => entry.pid),
        why: `${live.length} process(es) are still running under this app root, so file times after the `
          + 'last command cannot be attributed — tear the preview down and collect again',
      }
      : {}),
    files: files.sort((a, b) => b.at.localeCompare(a.at)).slice(0, 20),
  };
}

export function carriedFiles(scaffoldReports) {
  const carried = [];
  for (const verdict of scaffoldReports) {
    for (const key of ['authoredFilesRestored', 'businessRulesRestored', 'seedPlanRestored']) {
      const entry = verdict?.[key];
      if (!entry) continue;
      const files = Array.isArray(entry) ? entry : Array.isArray(entry.files) ? entry.files : [entry.file ?? key];
      for (const file of files) carried.push({ kind: key, file: typeof file === 'string' ? file : file?.path ?? String(file) });
    }
  }
  return carried;
}

// The run's own scripts. Every measured run wrote some — 0 to 12 per run, 58 across
// eight — and they are legitimate for building an input payload and illegitimate for
// writing the app. Which one a script is doing is answerable by whether it names the app
// path at all, so that is what is reported rather than a count of files.
export async function helperScriptsOf(runDir, appRoot) {
  const appName = path.basename(appRoot);
  let entries;
  try { entries = await readdir(runDir, { withFileTypes: true }); } catch { return { status: BLOCKED, why: 'run directory unreadable' }; }
  const scripts = entries
    .filter(entry => entry.isFile() && /\.(?:py|mjs|cjs|js|ts|sh)$/u.test(entry.name))
    .map(entry => entry.name);
  const targetingApp = [];
  for (const name of scripts) {
    const body = await readText(path.join(runDir, name));
    if (body && (body.includes(appName) || body.includes(appRoot))) targetingApp.push(name);
  }
  return { status: PASS, scripts: scripts.length, targetingApp: targetingApp.sort() };
}

// `scaffold --restart` archives the whole prior app rather than deleting it, so the
// archives are a count of how many times this run threw its app away and started over.
export async function restartsOf(workspaceRoot) {
  try {
    const entries = await readdir(workspaceRoot, { withFileTypes: true });
    return entries.filter(entry => entry.isDirectory() && /^generated-app\.interrupted-\d+$/u.test(entry.name)).length;
  } catch {
    return null;
  }
}

// ── 8. one run ───────────────────────────────────────────────────────────────────────
export async function collectRun(runDir, { expectBuild = null } = {}) {
  const label = path.basename(runDir);
  const workspaceRoot = path.join(runDir, 'app');
  const appRoot = await exists(path.join(workspaceRoot, 'generated-app'))
    ? path.join(workspaceRoot, 'generated-app')
    : workspaceRoot;
  const transcript = path.join(runDir, 'claude.stream.jsonl');
  const usage = await exists(transcript)
    ? await usageOfTranscript(transcript)
    : { status: BLOCKED, why: 'no claude.stream.jsonl' };
  const clocks = clocksOf({
    startedAt: await readText(path.join(runDir, 'started-at.txt')),
    finishedAt: await readText(path.join(runDir, 'finished-at.txt')),
    processTime: await readText(path.join(runDir, 'process-time.txt')),
    agentMs: usage.agentMs,
  });
  const flowLog = await readText(path.join(workspaceRoot, 'forge/nocode-flow.log'));
  const pipeline = pipelineOf(flowLog, { wallMs: clocks.wallMs });
  const windows = commandWindows(flowLog);
  const scaffoldReport = await readJson(path.join(appRoot, '.manus/scaffold-report.json'));
  const run = {
    label,
    runDir,
    appRoot,
    exitCode: Number((await readText(path.join(runDir, 'exit-code.txt')) ?? '').trim()),
    clocks,
    usage,
    pipeline,
    restarts: await restartsOf(workspaceRoot),
    provenance: await provenanceOf(appRoot, { expectBuild }),
    acceptance: await acceptanceOf(appRoot),
    waivers: await waiversOf(appRoot),
    contract: contractStats(await readJson(path.join(appRoot, 'industry/final-app-definition.json'))),
    handPatches: await handPatchesOf(appRoot, windows),
    carried: carriedFiles(scaffoldReport ? [scaffoldReport.verdict] : []),
    helperScripts: await helperScriptsOf(runDir, appRoot),
  };
  run.verdict = verdictOf(run);
  return run;
}

// The gate. `scored` requires positive evidence on every dimension; anything else is
// `blocked` with the reasons named, and a blocked run contributes no score. This is
// bench/rubric.mjs's rule applied one level up: a suite average that silently includes a
// run nobody could attribute to the arm under test is the same false green as a browser
// pass that returns `ok` with an empty result list.
export function verdictOf(run) {
  const reasons = [];
  if (run.provenance.status !== PASS) reasons.push(...(run.provenance.problems ?? [run.provenance.why]));
  if (run.usage.status === BLOCKED) reasons.push(run.usage.why);
  if (run.pipeline.status === BLOCKED) reasons.push(run.pipeline.why);
  if (run.contract.status === BLOCKED) reasons.push(run.contract.why);
  for (const [command, result] of Object.entries(run.acceptance)) {
    if (result.status === BLOCKED) reasons.push(`${command}: ${result.why ?? 'no evidence'}`);
  }
  // A replayed verify carries gate results computed on an earlier pass. That is fine
  // inside one run and worthless across arms: when the app was generated by one build and
  // checked by another, the carried gates are the *other* build's answer, and scoring them
  // as this arm's is the contamination this gate exists to refuse.
  const verify = run.acceptance.verify;
  if (verify?.replayed && verify.generatedBy && verify.checkedBy && verify.generatedBy !== verify.checkedBy) {
    reasons.push(`verify reused ${(verify.gates ?? 0) - (verify.gatesRecomputed ?? 0)} recorded gate(s), `
      + `but this app was generated by ${verify.generatedBy} and checked by ${verify.checkedBy}`);
  }
  if (run.handPatches.status === FAIL) {
    reasons.push(`${run.handPatches.outsidePipeline} file(s) in the app were written outside every pipeline command`);
  }
  if (run.handPatches.status === BLOCKED) reasons.push(run.handPatches.why);
  if (run.carried.length > 0) {
    reasons.push(`${run.carried.length} hand-authored file(s) carried across a --restart rather than generated`);
  }
  const authored = run.acceptance.verify?.authoredPages;
  if (Array.isArray(authored) && authored.length > 0) {
    reasons.push(`${authored.length} page(s) no longer render through ViewRenderer — authored, not generated: ${authored.slice(0, 3).join(', ')}`);
  }
  const failing = Object.entries(run.acceptance)
    .filter(([, result]) => result.status === FAIL)
    .map(([command]) => command);
  return {
    status: reasons.length > 0 ? BLOCKED : failing.length > 0 ? FAIL : PASS,
    scored: reasons.length === 0,
    failing,
    reasons,
  };
}

// ── 9. a suite ───────────────────────────────────────────────────────────────────────
export async function collectSuite(suiteRoot, { expectBuild = null } = {}) {
  const entries = await readdir(suiteRoot, { withFileTypes: true });
  const runDirs = entries
    .filter(entry => entry.isDirectory() && entry.name !== 'node_modules')
    .map(entry => path.join(suiteRoot, entry.name))
    .sort();
  const runs = [];
  for (const dir of runDirs) {
    if (!await exists(path.join(dir, 'app'))) continue;
    runs.push(await collectRun(dir, { expectBuild }));
  }
  applyWaiverDivergence(runs);
  return { schemaVersion: 1, suiteRoot, collectedAt: new Date().toISOString(), expectBuild, runs, totals: totalsOf(runs) };
}

/**
 * A run that waived a gate its peers did not.
 *
 * The gates `verify` waives are a property of the Skill, not of a request, so the set is
 * the same on every run — measured across the eight-run suite: `authorship`,
 * `photographs`, `projection`, identical in 8/8. A run that waives a fourth one has
 * loosened a gate rather than passed it, which is what ANTI_OVERFIT rule 3 names, and no
 * single run can be read to know it. The comparison is against the suite's own runs, so
 * this never carries a list of gate names it expects to see.
 *
 * A scanner over the Skill source for entity names taken from the evaluation contracts
 * was built first and is not here: measured over 118 PRD-unique terms against 158 source
 * files, it returned 26 hits, 16 of them after comments were stripped, and **all 16**
 * were generic domain vocabulary a domain-modelling skill legitimately carries
 * (`Account`, `Customer`, `Product`, `Role`, `Receipt`, …) or a prose example inside a
 * string. Precision 0/16 — reported here so it is not re-derived.
 */
export function applyWaiverDivergence(runs) {
  const sets = runs
    .map(run => (run.waivers?.status === PASS ? run.waivers.gates.join(',') : null))
    .filter(Boolean);
  if (sets.length < 3) return runs;
  const frequency = new Map();
  for (const set of sets) frequency.set(set, (frequency.get(set) ?? 0) + 1);
  const [common] = [...frequency.entries()].sort((a, b) => b[1] - a[1])[0];
  const expected = new Set(common.split(','));
  for (const run of runs) {
    if (run.waivers?.status !== PASS) continue;
    const extra = run.waivers.gates.filter(gate => !expected.has(gate));
    const missing = [...expected].filter(gate => !run.waivers.gates.includes(gate));
    run.waivers.divergedFromSuite = extra.length > 0 || missing.length > 0 ? { extra, missing } : null;
    if (extra.length > 0) {
      run.verdict.reasons.push(`waives ${extra.join(', ')}, which no other run in this suite waives`);
      run.verdict.scored = false;
      run.verdict.status = BLOCKED;
    }
  }
  return runs;
}

function sum(runs, read) {
  const values = runs.map(read).filter(value => Number.isFinite(value));
  return values.length === 0 ? null : values.reduce((total, value) => total + value, 0);
}

export function totalsOf(runs) {
  const scored = runs.filter(run => run.verdict.scored);
  const judged = runs.map(run => run.acceptance.judge?.score).filter(Number.isFinite);
  return {
    runs: runs.length,
    scored: scored.length,
    blocked: runs.length - scored.length,
    wallMs: sum(runs, run => run.clocks.wallMs),
    commandMs: sum(runs, run => run.pipeline.commandMs),
    costUsd: Number((sum(runs, run => run.usage.costUsd) ?? 0).toFixed(2)),
    turns: sum(runs, run => run.usage.turns),
    reworkCalls: sum(runs, run => run.pipeline.reworkCalls),
    restarts: sum(runs, run => run.restarts),
    judgeMean: judged.length === 0 ? null : Number((judged.reduce((a, b) => a + b, 0) / judged.length).toFixed(1)),
    // Reported apart from the mean: a mean over five judged runs and a mean over eight is
    // not the same number, and the count is the only thing that says which one this is.
    judged: judged.length,
  };
}

// ── 10. A/B ──────────────────────────────────────────────────────────────────────────
//
// Joined by run label, never by position: a suite missing one lane would otherwise pair
// every run after it against the wrong PRD and report eight regressions.
export function compareSuites(baseline, candidate) {
  const byLabel = new Map(baseline.runs.map(run => [run.label, run]));
  const lanes = [];
  for (const run of candidate.runs) {
    const before = byLabel.get(run.label);
    if (!before) { lanes.push({ label: run.label, status: BLOCKED, why: 'no baseline run with this label' }); continue; }
    lanes.push({
      label: run.label,
      status: run.verdict.scored && before.verdict.scored ? PASS : BLOCKED,
      why: run.verdict.scored && before.verdict.scored
        ? undefined
        : `not comparable: ${[...before.verdict.reasons, ...run.verdict.reasons].slice(0, 3).join('; ')}`,
      wallMs: delta(before.clocks.wallMs, run.clocks.wallMs),
      commandMs: delta(before.pipeline.commandMs, run.pipeline.commandMs),
      costUsd: delta(before.usage.costUsd, run.usage.costUsd),
      turns: delta(before.usage.turns, run.usage.turns),
      rework: delta(before.pipeline.reworkCalls, run.pipeline.reworkCalls),
      judge: delta(before.acceptance.judge?.score, run.acceptance.judge?.score),
      verifyFailing: setDelta(before.acceptance.verify?.failing, run.acceptance.verify?.failing),
      waivers: setDelta(before.waivers?.gates, run.waivers?.gates),
      contract: contractDelta(before.contract, run.contract),
    });
  }
  const comparable = lanes.filter(lane => lane.status === PASS);
  const regressed = comparable.filter(lane => (lane.judge?.change ?? 0) < 0 || (lane.verifyFailing?.added ?? []).length > 0);
  const improved = comparable.filter(lane => (lane.judge?.change ?? 0) > 0 || (lane.verifyFailing?.removed ?? []).length > 0);
  return {
    schemaVersion: 1,
    baseline: { suiteRoot: baseline.suiteRoot, totals: baseline.totals },
    candidate: { suiteRoot: candidate.suiteRoot, totals: candidate.totals },
    lanes,
    // ANTI_OVERFIT rule 7: the target PRD improves and two others do not regress. Stated
    // as a count rather than a judgement, because which lane was the target is the
    // caller's knowledge, not this file's.
    comparable: comparable.length,
    improved: improved.map(lane => lane.label),
    regressed: regressed.map(lane => lane.label),
    status: comparable.length < 3 ? BLOCKED : regressed.length > 0 ? FAIL : PASS,
    ...(comparable.length < 3
      ? { why: `only ${comparable.length} lane(s) are comparable; a no-regression claim needs at least 3 different PRDs` }
      : {}),
  };
}

function delta(before, after) {
  if (!Number.isFinite(before) || !Number.isFinite(after)) return null;
  return { before, after, change: Number((after - before).toFixed(2)) };
}

function setDelta(before, after) {
  const was = new Set(before ?? []);
  const now = new Set(after ?? []);
  return {
    added: [...now].filter(item => !was.has(item)).sort(),
    removed: [...was].filter(item => !now.has(item)).sort(),
  };
}

function contractDelta(before, after) {
  if (before?.status !== PASS || after?.status !== PASS) return null;
  const out = {};
  for (const key of ['entities', 'views', 'actions', 'stateMachines', 'transitions', 'workflows', 'roles', 'grants']) {
    if (before[key] !== after[key]) out[key] = { before: before[key], after: after[key] };
  }
  return out;
}

// ── 11. report ───────────────────────────────────────────────────────────────────────
const minutes = ms => (Number.isFinite(ms) ? (ms / 60000).toFixed(1) : '—');

function table(rows, headers) {
  const widths = headers.map((header, index) => Math.max(header.length, ...rows.map(row => String(row[index] ?? '').length)));
  const pad = (cell, index) => (index === 0 ? String(cell ?? '').padEnd(widths[index]) : String(cell ?? '').padStart(widths[index]));
  return [headers.map(pad).join('  '), ...rows.map(row => row.map(pad).join('  '))].join('\n');
}

export function renderSuite(suite) {
  const rows = suite.runs.map(run => [
    run.label,
    minutes(run.clocks.wallMs),
    minutes(run.pipeline.commandMs),
    run.pipeline.commandShareOfWallPct ?? '—',
    run.usage.costUsd ?? '—',
    run.usage.turns ?? '—',
    run.pipeline.reworkCalls ?? '—',
    run.restarts ?? '—',
    run.acceptance.verify?.status ?? '—',
    run.acceptance.smoke?.status ?? '—',
    run.acceptance.judge?.score ?? '—',
    run.contract.status === PASS ? `${run.contract.entities}/${run.contract.transitions}/${run.contract.workflows}/${run.contract.grants}` : 'blocked',
    run.handPatches.outsidePipeline ?? '—',
    run.verdict.scored ? 'scored' : 'BLOCKED',
  ]);
  const headers = ['run', 'wall_m', 'cmd_m', 'cmd%', 'usd', 'turns', 'rework', 'restart', 'verify', 'smoke', 'judge', 'ent/trans/wf/grant', 'patch', 'verdict'];
  const lines = [
    `suite ${suite.suiteRoot}  collected ${suite.collectedAt}`,
    table(rows, headers),
    '',
    `totals: ${suite.totals.runs} runs, ${suite.totals.scored} scored, ${suite.totals.blocked} blocked  |  `
      + `wall ${minutes(suite.totals.wallMs)}m  commands ${minutes(suite.totals.commandMs)}m  $${suite.totals.costUsd}  `
      + `judge mean ${suite.totals.judgeMean ?? '—'} over ${suite.totals.judged}`,
  ];
  const blocked = suite.runs.filter(run => !run.verdict.scored);
  if (blocked.length > 0) {
    lines.push('', 'blocked runs — no score is computed for these:');
    for (const run of blocked) {
      for (const reason of run.verdict.reasons) lines.push(`  ${run.label}: ${reason}`);
    }
  }
  return lines.join('\n');
}

export function renderComparison(comparison) {
  const rows = comparison.lanes.map(lane => [
    lane.label,
    lane.status,
    lane.wallMs ? `${(lane.wallMs.change / 60000).toFixed(1)}m` : '—',
    lane.commandMs ? `${(lane.commandMs.change / 1000).toFixed(1)}s` : '—',
    lane.costUsd ? lane.costUsd.change.toFixed(2) : '—',
    lane.turns ? lane.turns.change : '—',
    lane.rework ? lane.rework.change : '—',
    lane.judge ? lane.judge.change : '—',
    (lane.verifyFailing?.added ?? []).join(',') || '—',
    (lane.verifyFailing?.removed ?? []).join(',') || '—',
  ]);
  return [
    `A/B  baseline ${comparison.baseline.suiteRoot}  →  candidate ${comparison.candidate.suiteRoot}`,
    table(rows, ['lane', 'status', 'Δwall', 'Δcmd', 'Δusd', 'Δturns', 'Δrework', 'Δjudge', 'newly failing', 'newly passing']),
    '',
    `${comparison.status.toUpperCase()}: ${comparison.comparable} comparable lane(s), `
      + `improved ${comparison.improved.join(',') || 'none'}, regressed ${comparison.regressed.join(',') || 'none'}`,
    ...(comparison.why ? [comparison.why] : []),
  ].join('\n');
}

// ── main ─────────────────────────────────────────────────────────────────────────────
async function loadSuite(target, options) {
  const resolved = path.resolve(target);
  const info = await stat(resolved);
  if (info.isFile()) return JSON.parse(await readFile(resolved, 'utf8'));
  return collectSuite(resolved, options);
}

async function main() {
  const command = process.argv[2];
  if (command === 'collect') {
    const suiteRoot = arg('--suite');
    if (!suiteRoot) { process.stderr.write('bench/suite.mjs collect --suite <dir>\n'); process.exitCode = 1; return; }
    const suite = await collectSuite(path.resolve(suiteRoot), { expectBuild: arg('--expect-build') });
    const out = arg('--out');
    if (out) await writeFile(path.resolve(out), `${JSON.stringify(suite, null, 2)}\n`, 'utf8');
    process.stdout.write(process.argv.includes('--json') ? `${JSON.stringify(suite)}\n` : `${renderSuite(suite)}\n`);
    if (suite.totals.blocked > 0) process.exitCode = 1;
    return;
  }
  if (command === 'compare') {
    const before = arg('--baseline');
    const after = arg('--candidate');
    if (!before || !after) { process.stderr.write('bench/suite.mjs compare --baseline <dir|json> --candidate <dir|json>\n'); process.exitCode = 1; return; }
    const comparison = compareSuites(await loadSuite(before, {}), await loadSuite(after, {}));
    const out = arg('--out');
    if (out) await writeFile(path.resolve(out), `${JSON.stringify(comparison, null, 2)}\n`, 'utf8');
    process.stdout.write(process.argv.includes('--json') ? `${JSON.stringify(comparison)}\n` : `${renderComparison(comparison)}\n`);
    if (comparison.status !== PASS) process.exitCode = 1;
    return;
  }
  process.stderr.write('usage: bench/suite.mjs collect --suite <dir> | compare --baseline <a> --candidate <b>\n');
  process.exitCode = 1;
}

if (process.argv[1] && path.resolve(process.argv[1]) === fileURLToPath(import.meta.url)) {
  await main();
}
