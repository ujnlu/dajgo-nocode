#!/usr/bin/env node
// The end-to-end benchmark: one PRD in, one timed, evidence-backed run out.
//
// Two rules this harness exists to enforce, both learned the expensive way:
//
//   1. Time is measured with `process.hrtime.bigint()`, never with `date +%s`. The
//      shell scripts under temp/ round every stage to a whole second, which is fine
//      for a 60s scaffold and useless for telling a 400ms brief from a 900ms one.
//   2. The app is generated OUTSIDE this repository. A generated app under the repo
//      is inside Tailwind v4's source-scanning root (it walks up to the nearest
//      .git), so a peer session's write lands in the app under test as a console
//      error. Default output root is /tmp, and --out is rejected if it resolves
//      inside the repo.
//
// Stages are recorded even when they fail; a run that dies at scaffold still yields
// the timings of everything before it, which is the whole point of a benchmark.
import { spawn } from 'node:child_process';
import { mkdir, readFile, rm, writeFile } from 'node:fs/promises';
import { existsSync } from 'node:fs';
import path from 'node:path';
import process from 'node:process';
import { fileURLToPath, pathToFileURL } from 'node:url';

import { teardownRoot, writeJsonAtomic } from './harness.mjs';

const HERE = path.dirname(fileURLToPath(import.meta.url));
const REPO = path.resolve(HERE, '..');
const NOCODE = path.join(REPO, 'packages/nocode/nocode.mjs');

function arg(name, fallback = undefined) {
  const index = process.argv.indexOf(`--${name}`);
  if (index === -1) return fallback;
  const value = process.argv[index + 1];
  return value && !value.startsWith('--') ? value : true;
}

const now = () => process.hrtime.bigint();
const msSince = start => Number(now() - start) / 1e6;

// One stage: spawn, wall-clock it, keep both streams, never throw. The caller
// decides whether a non-zero exit ends the run — `verify` reporting findings is not
// the same kind of event as `scaffold` failing to write a file.
async function stage(name, argv, { stdinFile = null, cwd = REPO, env = {} } = {}) {
  const started = now();
  const child = spawn(process.execPath, argv, {
    cwd,
    env: { ...process.env, ...env },
    stdio: [stdinFile ? 'pipe' : 'ignore', 'pipe', 'pipe'],
  });
  if (stdinFile) {
    const body = await readFile(stdinFile);
    child.stdin.end(body);
  }
  const out = [];
  const err = [];
  child.stdout.on('data', chunk => out.push(chunk));
  child.stderr.on('data', chunk => err.push(chunk));
  const code = await new Promise(resolve => {
    child.on('error', () => resolve(-1));
    child.on('close', resolve);
  });
  const stdout = Buffer.concat(out).toString('utf8');
  const stderr = Buffer.concat(err).toString('utf8');
  return {
    name,
    ms: Math.round(msSince(started)),
    exit: code,
    stdoutBytes: Buffer.byteLength(stdout),
    stderrBytes: Buffer.byteLength(stderr),
    stdout,
    stderr,
  };
}

// A stage's JSON verdict, when it emitted one. forge and nocode both write a single
// compact JSON line to stdout; a stage that dies before that leaves prose there.
function verdict(record) {
  const lines = record.stdout.trim().split('\n').filter(Boolean);
  for (let index = lines.length - 1; index >= 0; index -= 1) {
    try {
      return JSON.parse(lines[index]);
    } catch {
      // not the JSON line
    }
  }
  return null;
}

// `status` answers "did the pipeline run to completion", and it stays `ok` when a gate
// fails on purpose -- a failing verify is a real outcome to measure, not a harness
// error. That is a useful distinction and a dangerous headline: a summary line reading
// `"status":"ok"` beside `"verify":"blocked"` was read as a pass, twice. So the run
// also carries the acceptance question under its own name, and the summary prints both.
// Nothing here decides *why* a gate failed -- that is the rubric's job, over the
// observation and the ledger.
export function acceptance(run) {
  // `ok`, not `pass`. This field is `nocode verify`'s top-level status copied verbatim,
  // and that vocabulary is `ok` / `blocked` — `pass` is the *per-gate* word, one level
  // down in `gates[]`. Compared against `pass` this was false for every run that could
  // ever be measured, so run7's lane-2 was reported `accepted: false` beside its own
  // `acceptedWhy: "verify ok; browserQa ok"`: a boolean and the prose explaining it,
  // disagreeing inside one object.
  //
  // The two neighbouring fields are deliberately treated differently, because they are
  // not the same kind of thing:
  //
  //   `browserQa.status` is a *duplicate* -- verify.mjs derives it and the top-level
  //   status from one `passed` boolean, so a top-level `ok` already carries the browser
  //   verdict and re-checking it here would be a second source of truth for one fact.
  //
  //   `gates[]` is the *primary datum* the top-level status is folded out of
  //   (`failed.length === 0 ? 'ok' : 'blocked'`), and a fold loses arity. It costs one
  //   clause to ask the rows themselves, `acceptedWhy` already reads them to name what
  //   failed, and the failure it forecloses is the silent one: an `ok` fold over a row
  //   that says `fail` would be accepted with `acceptedWhy: null`, so the gate that
  //   failed would never be printed. It can only ever refuse, never falsely accept.
  const accepted = run.status === 'ok'
    && run.verify?.status === 'ok'
    && !run.verifyExit
    && !run.verify?.gates?.some(gate => gate.status === 'fail');
  return {
    accepted,
    acceptedWhy: accepted
      ? null
      : run.status !== 'ok'
        ? `pipeline ${run.status} at ${run.failedStage}`
        : `verify ${run.verify?.status ?? 'absent'}`
          + (run.verifyExit ? ` (exit ${run.verifyExit})` : '')
          + (run.verify?.gates?.some(g => g.status === 'fail')
            ? `: ${run.verify.gates.filter(g => g.status === 'fail').map(g => g.gate).join(', ')} failed`
            : '')
          + (run.verify?.browserQa ? `; browserQa ${run.verify.browserQa.status}` : ''),
  };
}

// `nocode preview` is a short-lived launcher. It starts the actual detached dev
// server, writes that server's identity to forge/preview.json, and then exits. The
// launcher's PID therefore cannot be used to tear the preview down reliably.
export async function previewProcessIdentity(appRoot, fallbackPid, { read = readFile } = {}) {
  try {
    const record = JSON.parse(await read(path.join(appRoot, 'forge/preview.json'), 'utf8'));
    if (Number.isInteger(record?.pid) && record.pid > 0) {
      return {
        pid: record.pid,
        url: typeof record.url === 'string' && record.url ? record.url : null,
        source: 'preview-record',
      };
    }
  } catch {
    // A launcher failure can leave no record. Preserve the old best-effort fallback
    // so teardown still has a process group to try instead of silently doing nothing.
  }
  return {
    pid: Number.isInteger(fallbackPid) && fallbackPid > 0 ? fallbackPid : null,
    url: null,
    source: 'wrapper-fallback',
  };
}

async function main() {
  const prd = path.resolve(arg('prd') ?? '');
  if (!prd || !existsSync(prd)) throw new Error(`--prd <file> required (got ${prd || 'nothing'})`);
  const label = arg('label') ?? path.basename(prd, '.md');
  const out = path.resolve(arg('out') ?? `/tmp/dajgo-bench/${label}`);
  if (out.startsWith(`${REPO}${path.sep}`) || out === REPO) {
    throw new Error(
      `--out must be outside the repository (${out} is inside ${REPO}). A generated app under `
        + 'the repo shares Tailwind\'s source root with it; peer sessions\' writes then reach '
        + 'the app under test as console errors.',
    );
  }
  const payload = arg('payload') ? path.resolve(arg('payload')) : null;
  const browser = Boolean(arg('browser'));
  const keep = Boolean(arg('keep'));

  await rm(out, { recursive: true, force: true });
  await mkdir(out, { recursive: true });
  const app = path.join(out, 'app');

  const run = {
    schemaVersion: 1,
    label,
    prd: path.relative(REPO, prd),
    prdBytes: (await readFile(prd)).byteLength,
    out,
    browser,
    node: process.version,
    stages: [],
    // Wall clock across the whole pipeline, including the harness's own overhead
    // between stages, because that is what the user's 10 minutes actually contains.
    totalMs: 0,
    status: 'ok',
  };

  const t0 = now();
  // bench.json used to be written once, after preview, on the way out. A stage that
  // hung -- and no stage here is given a timeout -- took every completed stage's timing
  // with it, and the caller found a run directory full of *.out files with nothing
  // saying what they were. Each recorded stage is now written through immediately, so
  // an interrupted run still leaves the timings it had already earned.
  const benchFile = path.join(out, 'bench.json');
  const persist = () => writeJsonAtomic(benchFile, run);
  const record = record_ => {
    const { stdout, stderr, ...rest } = record_;
    run.stages.push({ ...rest, cumulativeMs: Math.round(msSince(t0)) });
    persist();
    return record_;
  };
  persist();

  // --- brief -------------------------------------------------------------
  const brief = record(await stage('brief', [NOCODE, 'brief', app, '--prompt-stdin'], { stdinFile: prd }));
  await writeFile(path.join(out, 'brief.out'), brief.stdout);
  await writeFile(path.join(out, 'brief.err'), brief.stderr);
  if (brief.exit !== 0) {
    run.status = 'failed';
    run.failedStage = 'brief';
  }

  // The pack-coverage branch. `scaffold` refuses with REQUIREMENT_DOMAIN_GAP when the
  // matched pack under-covers the request, so a benchmark that ignores this reports a
  // fast failure as a fast run. Recorded as a first-class fact about the PRD.
  const briefJson = verdict(brief);
  run.pack = briefJson?.packs ?? null;
  run.audience = briefJson?.audience ?? null;
  run.locale = briefJson?.locale ?? null;
  run.briefEntities = briefJson?.entities ?? null;
  run.coverage = briefJson?.coverage ?? briefJson?.underCovers ?? null;
  run.briefWarnings = Object.keys(briefJson ?? {}).filter(key => key === key.toUpperCase() && key.length > 3);

  // --- delivery decision -----------------------------------------------
  // `derive` refuses without `forge/delivery-decision.json` (DELIVERY_DECISION_REQUIRED), and
  // the renderer gate had been stopping at derive on all three lanes because of it — a gate
  // that never reaches the browser reads as green-by-absence. The bench PRDs are server
  // products; author the draft the command prints: every span stays as drafted, the first
  // non-heading span carries the server claim, then save it back through the same command.
  if (run.status === 'ok' && payload) {
    const draftRun = record(await stage('delivery-draft', [NOCODE, 'delivery', app]));
    const draft = verdict(draftRun)?.draft;
    if (!draft) {
      run.status = 'failed';
      run.failedStage = 'delivery';
    } else {
      draft.mode = 'server';
      const claim = draft.evidence.find(span => span.text.trim() !== '' && !span.text.trim().startsWith('#'))
        ?? draft.evidence[0];
      if (claim) { claim.purpose = 'delivery'; claim.mode = 'server'; }
      const decisionFile = path.join(out, 'delivery-decision.json');
      await writeFile(decisionFile, JSON.stringify(draft, null, 1));
      const saved = record(await stage('delivery', [NOCODE, 'delivery', app, '--file', decisionFile]));
      if (saved.exit !== 0) {
        run.status = 'failed';
        run.failedStage = 'delivery';
      }
    }
  }

  if (run.status === 'ok' && payload) {
    // 基准载荷早于「状态值必须带极性」那道门（NOCODE_DECLARATION_STRUCTURAL_GAP）；它们是固定的
    // 参照域，不为过门改内容，按文档走 `--allow-unstated-polarity`——把省略记成决定，判据照印。
    const derive = record(await stage('derive', [NOCODE, 'derive', app, '--stdin', '--allow-unstated-polarity'], { stdinFile: payload }));
    await writeFile(path.join(out, 'derive.out'), derive.stdout);
    await writeFile(path.join(out, 'derive.err'), derive.stderr);
    if (derive.exit !== 0) {
      run.status = 'failed';
      run.failedStage = 'derive';
    }
  }

  const remaining = [
    ['scaffold', [NOCODE, 'scaffold', app]],
    ['fixtures', [NOCODE, 'fixtures', app, '--apply']],
    ['verify', browser ? [NOCODE, 'verify', app, '--browser'] : [NOCODE, 'verify', app]],
  ];
  for (const [name, argv] of remaining) {
    if (run.status !== 'ok') break;
    const result = record(await stage(name, argv));
    await writeFile(path.join(out, `${name}.out`), result.stdout);
    await writeFile(path.join(out, `${name}.err`), result.stderr);
    const json = verdict(result);
    if (name === 'verify') {
      run.verify = json
        ? {
          status: json.status,
          gates: (json.results ?? []).map(g => ({ gate: g.gate, status: g.status })),
          browserQa: json.browserQa
            ? { status: json.browserQa.status, findings: json.browserQa.findings }
            : undefined,
        }
        : { status: 'blocked', why: 'verify emitted no JSON verdict' };
      // A failing verify is a real outcome to measure, not a harness error: the run
      // still produced an app, and the rubric is what decides whether it passes.
      if (result.exit !== 0) run.verifyExit = result.exit;
    } else if (result.exit !== 0) {
      run.status = 'failed';
      run.failedStage = name;
      run.failure = (result.stderr || result.stdout).slice(-2000);
    }
  }

  // --- preview -----------------------------------------------------------
  // Started, timed to first URL, then torn down unless --keep. The dev server is the
  // last thing between a green pipeline and a user looking at their product, so its
  // startup belongs inside the measured budget.
  if (run.status === 'ok') {
    const started = now();
    const child = spawn(process.execPath, [NOCODE, 'preview', app], {
      cwd: REPO,
      stdio: ['ignore', 'pipe', 'pipe'],
      detached: true,
    });
    let text = '';
    const url = await new Promise(resolve => {
      const timer = setTimeout(() => resolve(null), 120_000);
      child.stdout.on('data', chunk => {
        text += chunk.toString('utf8');
        const match = text.match(/"url":"([^"]+)"/);
        if (match) {
          clearTimeout(timer);
          resolve(match[1]);
        }
      });
      child.on('close', () => {
        clearTimeout(timer);
        resolve(null);
      });
    });
    run.stages.push({
      name: 'preview',
      ms: Math.round(msSince(started)),
      exit: url ? 0 : -1,
      cumulativeMs: Math.round(msSince(t0)),
    });
    const previewIdentity = await previewProcessIdentity(app, child.pid);
    run.previewUrl = previewIdentity.url ?? url;
    run.previewPid = previewIdentity.pid;
    run.previewPidSource = previewIdentity.source;
    persist();
    if (!keep) {
      // One SIGTERM to the recorded group used to be the whole teardown, and it is
      // wrong in two ways that compound: `npm run dev` -> `sh -c` -> `tsx` -> node is
      // four processes, and the one holding the port is restarted by its supervisor if
      // only it is signalled. Tear down by what the processes are working on instead,
      // and record what survived rather than assuming nothing did.
      run.teardown = await teardownRoot(app, {
        previewPid: run.previewPid,
        previewUrl: run.previewUrl,
      });
    } else {
      child.unref();
    }
  }

  run.totalMs = Math.round(msSince(t0));

  Object.assign(run, acceptance(run));

  persist();
  process.stdout.write(`${JSON.stringify({
    label: run.label,
    status: run.status,
    accepted: run.accepted,
    acceptedWhy: run.acceptedWhy,
    failedStage: run.failedStage,
    totalMs: run.totalMs,
    totalS: Math.round(run.totalMs / 100) / 10,
    stages: run.stages.map(s => `${s.name}=${(s.ms / 1000).toFixed(1)}s`),
    pack: run.pack,
    verify: run.verify?.status,
    verifyExit: run.verifyExit,
    browserQa: run.verify?.browserQa?.status,
    previewUrl: run.previewUrl,
    out,
  })}\n`);
}

// Run when invoked, importable when not. `acceptance` above is this harness's actual
// claim about whether a run passed, and is tested directly; importing this file to
// reach it used to start a whole pipeline against a --prd that was never passed.
if (process.argv[1] && import.meta.url === pathToFileURL(process.argv[1]).href) {
  main().catch(error => {
    process.stderr.write(`${error.stack}\n`);
    process.exit(1);
  });
}
