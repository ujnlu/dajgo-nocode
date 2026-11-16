// Two things the benchmark harness kept getting wrong, extracted so they can be
// tested without spawning a dev server or a three-lane suite.
//
// Both are the same mistake in different clothes: addressing something by a value
// recorded earlier, and trusting that the value still names the thing.
//
//   1. A run's results lived in memory until the very end. `orchestrate.mjs` built its
//      manifest after `Promise.all` over every lane, so one hung lane -- and no child
//      here is ever given a timeout -- lost the completed lanes with it. Measured:
//      /tmp/dajgo-final-bench-run5-{1,2,3} each hold a finished lane (bench.json,
//      rubric.json and verdict.json all written at 07:19:00) under a run root with no
//      manifest.json, no SUITE.md and no contention.json. The lanes ran; the evidence
//      that they ran was never written down.
//
//   2. Teardown addressed the preview by the port in `bench.json`. The template dev
//      server shifts port on collision and prints the real one to its log, so the
//      recorded port names where the server was *going* to listen. Measured on run3:
//      recorded 4313/4314/4315, all three reported `killed=false, portReleased=false`
//      -- true statements aimed at three ports nobody was listening on -- while the
//      live server sat on 4324 with its cwd inside the lane it belonged to, and was
//      still there 50 minutes later. A leftover server rebuilds `.manus-logs` at its
//      own absolute path and the next run into that --out dies at WORKSPACE_CONFLICT.
//
// So: persist after every lane settles rather than once at the end, and address the
// preview by what it *is* -- a process working inside this run's directory -- rather
// than by a port or a pid noted before it started.
import { readFileSync, readdirSync, readlinkSync, renameSync, writeFileSync } from 'node:fs';
import path from 'node:path';
import process from 'node:process';

// --- durable writes ----------------------------------------------------------
// Synchronous and atomic, both on purpose. Synchronous because the last chance to
// write a manifest is inside a signal handler, where a promise never resolves.
// Atomic because a manifest truncated by the kill it was reacting to is worse than
// no manifest: it parses as far as it goes and reads as a complete, shorter run.
export function writeJsonAtomic(file, value) {
  const temporary = `${file}.tmp-${process.pid}`;
  writeFileSync(temporary, `${JSON.stringify(value, null, 2)}\n`);
  renameSync(temporary, file);
  return file;
}

// --- the manifest ledger -----------------------------------------------------
// A lane that finished is a fact. It stops being a fact the moment it exists only in
// this process's heap, so every settled lane is written through to disk immediately
// and the file on disk says whether more are coming.
//
// `partial: true` is the whole point of the shape: a reader that finds a manifest
// must be able to tell "this is the suite" from "this is what the suite had reached",
// and neither the lane count nor the presence of the file can tell them apart.
export function createLedger({ file, base = {}, write = writeJsonAtomic, now = Date.now }) {
  if (!file) throw new Error('createLedger requires a file');
  const startedAt = now();
  const lanes = [];
  let finished = false;
  let lastError = null;

  const snapshot = (extra = {}) => ({
    ...base,
    startedAt: new Date(startedAt).toISOString(),
    updatedAt: new Date(now()).toISOString(),
    partial: !finished,
    lanes: [...lanes],
    ...(lastError ? { harnessError: lastError } : {}),
    ...extra,
  });

  const flush = (extra = {}) => {
    const value = snapshot(extra);
    write(file, value);
    return value;
  };

  // Opened on disk immediately, before the first lane starts. A suite that dies
  // before any lane settles still leaves a run root that says what it was and when it
  // began; the alternative is a directory of *.out files with nothing naming them.
  flush();

  return {
    lanes,
    snapshot,
    flush,
    // Record one lane and write immediately. Returns the entry so a caller can keep
    // using it; the copy on disk is taken now, not when the suite ends.
    settle(entry) {
      lanes.push(entry);
      flush();
      return entry;
    },
    // Something the run itself could not recover from. Kept in the manifest rather
    // than only on stderr, because stderr is not one of the files the rubric reads.
    fail(error) {
      lastError = String(error?.stack ?? error).slice(0, 2000);
      flush();
      return lastError;
    },
    // The one call that clears `partial`. Anything that reaches disk without it is,
    // accurately, an unfinished run.
    finish(extra = {}) {
      finished = true;
      return flush(extra);
    },
  };
}

// Flush on the ways a run ends that are not `finish()`. Signals and an uncaught throw
// both used to leave nothing behind; the completed lanes were already earned.
export function guardLedger(ledger, {
  on = (event, handler) => process.on(event, handler),
  exit = code => process.exit(code),
  signals = ['SIGINT', 'SIGTERM', 'SIGHUP'],
} = {}) {
  const guarded = [];
  for (const signal of signals) {
    const handler = () => {
      ledger.fail(`interrupted by ${signal}`);
      exit(130);
    };
    on(signal, handler);
    guarded.push(signal);
  }
  const onError = error => {
    ledger.fail(error);
    exit(1);
  };
  on('uncaughtException', onError);
  on('unhandledRejection', onError);
  return guarded;
}

// --- who is working inside this directory ------------------------------------
// The ownership question, asked of /proc rather than of a port. A dev server that
// moved to another port still has its cwd in the app it is serving; that is the
// property that does not drift.
const defaultProc = {
  listPids: (procDir = '/proc') => readdirSync(procDir).filter(name => /^\d+$/u.test(name)).map(Number),
  cwdOf: (pid, procDir = '/proc') => {
    try { return readlinkSync(path.join(procDir, String(pid), 'cwd')); } catch { return null; }
  },
  // Field 5 of /proc/<pid>/stat, read the only way that survives a comm containing
  // ')' or a space: everything up to the last ')' is pid and comm, the rest is fields
  // 3 onward. `stat.split(' ')[4]` is wrong for `(sh -c foo)` and wrong quietly.
  pgidOf: (pid, procDir = '/proc') => {
    try {
      const stat = readFileSync(path.join(procDir, String(pid), 'stat'), 'utf8');
      const tail = stat.slice(stat.lastIndexOf(')') + 2).split(' ');
      const pgid = Number(tail[2]);
      return Number.isInteger(pgid) && pgid > 0 ? pgid : null;
    } catch { return null; }
  },
};

function isInside(child, parent) {
  if (!child || !parent) return false;
  const from = path.resolve(parent);
  const to = path.resolve(child);
  return to === from || to.startsWith(`${from}${path.sep}`);
}

// Every live process whose cwd is `root` or below it. `self` is excluded so a harness
// running from inside its own run root cannot order its own execution.
export function processesUnder(root, { procDir = '/proc', proc = defaultProc, self = process.pid } = {}) {
  const found = [];
  let pids;
  try { pids = proc.listPids(procDir); } catch { return found; }
  for (const pid of pids) {
    if (pid === self) continue;
    const cwd = proc.cwdOf(pid, procDir);
    if (!isInside(cwd, root)) continue;
    found.push({ pid, cwd, pgid: proc.pgidOf(pid, procDir) });
  }
  return found.sort((a, b) => a.pid - b.pid);
}

const wait = ms => new Promise(resolve => { setTimeout(resolve, ms); });

// Tear down everything working inside `root`, and report what actually happened.
//
// Groups, not processes: `npm run dev` -> `sh -c` -> `tsx` -> node is four of them, and
// signalling the one that holds the port leaves the supervisor to restart it. A group is
// only signalled when the group leader is itself inside `root` (or is the pid the run
// recorded), so a shared group -- the harness's own, say -- is never swept up by a
// descendant that happened to chdir into the app.
//
// `released` is the honest predicate and it is about processes, not ports: nothing is
// working inside this directory any more. The old `portReleased` could report false
// forever while the thing it meant to kill ran untouched on a different port.
export async function teardownRoot(root, {
  previewPid = null,
  previewUrl = null,
  kill = (pid, signal) => process.kill(pid, signal),
  scan = (r, options) => processesUnder(r, options),
  sleep = wait,
  attempts = 4,
  settleMs = 700,
  procDir = '/proc',
  proc = defaultProc,
  self = process.pid,
} = {}) {
  const result = {
    root,
    recordedPid: previewPid ?? null,
    // Kept for the record and never used as a target: a run that shifted port has a
    // stale one here, and that is exactly the discrepancy worth being able to see.
    recordedPort: previewUrl ? Number(new URL(previewUrl).port) || null : null,
    signalled: [],
    survivors: [],
    rounds: 0,
    released: false,
  };

  const signalOnce = (pid, signal, why) => {
    try {
      kill(pid, signal);
      result.signalled.push({ pid, signal, why });
      return true;
    } catch {
      return false;   // already gone, or not ours
    }
  };

  // The recorded pid first: usually right, always cheap, and it is the group leader
  // bench/run.mjs created with detached:true.
  if (previewPid) signalOnce(-previewPid, 'SIGTERM', 'recorded pid group');

  for (let round = 0; round < attempts; round += 1) {
    result.rounds = round + 1;
    await sleep(settleMs);
    const living = scan(root, { procDir, proc, self });
    if (living.length === 0) {
      result.released = true;
      result.survivors = [];
      return result;
    }
    result.survivors = living.map(({ pid, cwd }) => ({ pid, cwd }));
    // Escalate: a watcher that ignores SIGTERM gets one round to notice before SIGKILL.
    const signal = round === 0 ? 'SIGTERM' : 'SIGKILL';
    const owned = new Set(living.map(entry => entry.pid));
    const groups = new Set();
    for (const entry of living) {
      const leaderIsOurs = entry.pgid
        && (owned.has(entry.pgid) || entry.pgid === previewPid || isInside(proc.cwdOf(entry.pgid, procDir), root));
      if (leaderIsOurs) groups.add(entry.pgid);
    }
    for (const pgid of groups) signalOnce(-pgid, signal, 'group inside root');
    for (const entry of living) {
      if (entry.pgid && groups.has(entry.pgid)) continue;
      signalOnce(entry.pid, signal, 'process inside root');
    }
  }

  await sleep(settleMs);
  result.survivors = scan(root, { procDir, proc, self }).map(({ pid, cwd }) => ({ pid, cwd }));
  result.released = result.survivors.length === 0;
  return result;
}
