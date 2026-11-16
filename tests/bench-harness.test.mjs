// Two benchmark-harness defects, both of the form "addressed by a value recorded
// earlier, and the value stopped naming the thing".
//
//   * The manifest was built after every lane resolved, so a suite that never reached
//     that line left three finished lanes with nothing saying they had finished.
//     /tmp/dajgo-final-bench-run5-{1,2,3} are the measured case: bench.json,
//     rubric.json and verdict.json all written at 07:19:00, and no manifest.json,
//     SUITE.md or contention.json at any of the three run roots.
//   * Teardown aimed at the port in bench.json. The dev server shifts port on
//     collision, so on run3 teardown reported `killed=false, portReleased=false` for
//     4313/4314/4315 -- three true statements about three ports nobody was listening
//     on -- while the server it meant to kill held 4324 with its cwd inside the lane,
//     and was still holding it 50 minutes later.
//
// Both are tested through the mechanism rather than its output: the ledger is asserted
// against what is on disk *before* the suite ends, and teardown against which pids were
// signalled given a process table where the recorded port is wrong.
import assert from 'node:assert/strict';
import { spawn } from 'node:child_process';
import { mkdirSync, mkdtempSync, readFileSync, readdirSync, rmSync } from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import test from 'node:test';
import { fileURLToPath } from 'node:url';

import { createLedger, guardLedger, processesUnder, teardownRoot, writeJsonAtomic } from '../bench/harness.mjs';
import * as benchRun from '../bench/run.mjs';

const REPO = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..');

const noSleep = async () => {};

test('the benchmark tears down the actual detached preview rather than its exited wrapper', async () => {
  assert.equal(typeof benchRun.previewProcessIdentity, 'function');
  const identity = await benchRun.previewProcessIdentity('/tmp/bench-run/lane/app', 4242, {
    read: async file => {
      assert.equal(file, '/tmp/bench-run/lane/app/forge/preview.json');
      return JSON.stringify({ pid: 900, url: 'http://127.0.0.1:4324' });
    },
  });
  assert.deepEqual(identity, {
    pid: 900,
    url: 'http://127.0.0.1:4324',
    source: 'preview-record',
  });
});

// A process table the tests own, so "did teardown kill it" is a fact rather than a
// hope. `kill` removes the pid the way a signal that worked would.
function fakeProc(rows, { deaf = new Set() } = {}) {
  const table = new Map(rows.map(row => [row.pid, { ...row }]));
  const signals = [];
  return {
    signals,
    table,
    proc: {
      listPids: () => [...table.keys()],
      cwdOf: pid => table.get(pid)?.cwd ?? null,
      pgidOf: pid => table.get(pid)?.pgid ?? null,
    },
    kill: (target, signal) => {
      signals.push({ target, signal });
      const victims = target < 0
        ? [...table.values()].filter(row => row.pgid === -target)
        : [table.get(target)].filter(Boolean);
      if (victims.length === 0) throw new Error('ESRCH');
      for (const victim of victims) {
        if (deaf.has(victim.pid) && signal !== 'SIGKILL') continue;
        table.delete(victim.pid);
      }
    },
  };
}

test('a lane that finished is on disk before the suite ends', () => {
  const writes = [];
  const ledger = createLedger({ file: '/tmp/does-not-matter/manifest.json', base: { schemaVersion: 1 }, write: (file, value) => writes.push({ file, value }) });

  ledger.settle({ label: 'prd-1', status: 'pass' });
  // The claim is about timing, so it is asserted at the point the old code had
  // written nothing at all: one lane in, suite still running.
  assert.equal(writes.length, 2, 'one write to open the file, one for the settled lane');
  const afterFirst = writes.at(-1).value;
  assert.deepEqual(afterFirst.lanes.map(l => l.label), ['prd-1']);
  assert.equal(afterFirst.partial, true,
    'a manifest written mid-suite must say so; a reader cannot otherwise tell a short suite from an unfinished one');
  assert.equal(afterFirst.schemaVersion, 1, 'base fields travel with every flush');

  ledger.settle({ label: 'prd-2', status: 'fail' });
  assert.deepEqual(writes.at(-1).value.lanes.map(l => l.label), ['prd-1', 'prd-2']);

  const final = ledger.finish({ suite: { pass: 1, fail: 1 } });
  assert.equal(final.partial, false, 'finish() is the only thing that clears partial');
  assert.equal(writes.at(-1).value.suite.fail, 1);
});

test('a suite killed mid-run leaves the lanes it had already earned', () => {
  const writes = [];
  const exits = [];
  const handlers = new Map();
  const ledger = createLedger({ file: '/x/manifest.json', write: (file, value) => writes.push(value) });
  ledger.settle({ label: 'prd-1', status: 'pass' });
  guardLedger(ledger, {
    on: (event, handler) => handlers.set(event, handler),
    exit: code => exits.push(code),
  });

  assert.ok(handlers.has('SIGTERM') && handlers.has('SIGINT'), 'signals are the way these runs actually end');
  handlers.get('SIGTERM')();

  const last = writes.at(-1);
  assert.deepEqual(last.lanes.map(l => l.label), ['prd-1'], 'the finished lane survives the interrupt');
  assert.match(last.harnessError, /SIGTERM/u, 'and the manifest says why it stopped');
  assert.equal(last.partial, true);
  assert.deepEqual(exits, [130]);
});

test('an uncaught throw is recorded in the manifest, not only on stderr', () => {
  const writes = [];
  const handlers = new Map();
  const ledger = createLedger({ file: '/x/manifest.json', write: (file, value) => writes.push(value) });
  guardLedger(ledger, { on: (event, handler) => handlers.set(event, handler), exit: () => {} });
  handlers.get('uncaughtException')(new Error('lane exploded'));
  assert.match(writes.at(-1).harnessError, /lane exploded/u,
    'stderr is not one of the files the rubric reads');
});

test('a manifest is never left half-written', () => {
  const dir = mkdtempSync(path.join(os.tmpdir(), 'bench-harness-'));
  try {
    const file = path.join(dir, 'manifest.json');
    writeJsonAtomic(file, { lanes: [{ label: 'a' }] });
    writeJsonAtomic(file, { lanes: [{ label: 'a' }, { label: 'b' }] });
    assert.deepEqual(readdirSync(dir), ['manifest.json'],
      'the temp file is renamed into place, not left beside it');
    assert.equal(JSON.parse(readFileSync(file, 'utf8')).lanes.length, 2);
  } finally {
    rmSync(dir, { recursive: true, force: true });
  }
});

test('teardown finds a preview that moved to a different port', async () => {
  // run3 exactly: bench.json recorded 4314 and the pid that had already exited; the
  // live server was on 4324 with its cwd inside the lane.
  const root = '/tmp/bench-run/lane-two/app';
  const { proc, kill, signals, table } = fakeProc([
    { pid: 900, cwd: root, pgid: 900 },                       // npm run dev, group leader
    { pid: 901, cwd: `${root}/generated-app`, pgid: 900 },     // sh -c
    { pid: 902, cwd: `${root}/generated-app`, pgid: 900 },     // tsx watch, holds :4324
    { pid: 500, cwd: '/home/someone/else', pgid: 500 },        // a peer session's work
  ]);

  const result = await teardownRoot(root, {
    previewPid: 4242,                                  // recorded, already exited
    previewUrl: 'http://127.0.0.1:4314',               // recorded, stale
    kill, proc, sleep: noSleep, self: 1,
  });

  assert.equal(result.released, true, 'nothing is working inside the run root any more');
  assert.deepEqual(result.survivors, []);
  assert.equal(result.recordedPort, 4314,
    'the stale port is kept as a fact about the run, never used as the target');
  assert.ok(table.has(500), "a peer session's process is not ours to kill");
  assert.ok(signals.some(s => s.target === -900),
    'the whole group goes: signalling only the process holding the port leaves its supervisor to restart it');
});

test('teardown reports the processes it could not kill instead of a port it could not bind', async () => {
  const root = '/tmp/bench-run/lane-three/app';
  const { proc, signals } = fakeProc([{ pid: 700, cwd: `${root}/generated-app`, pgid: 700 }]);
  const result = await teardownRoot(root, {
    previewUrl: 'http://127.0.0.1:4315',
    kill: (target, signal) => { signals.push({ target, signal }); },   // signals land, nothing dies
    proc, sleep: noSleep, self: 1, attempts: 2,
  });

  assert.equal(result.released, false);
  assert.deepEqual(result.survivors, [{ pid: 700, cwd: `${root}/generated-app` }],
    'a survivor is named with the directory that proves it belongs to this run');
  assert.ok(signals.some(s => s.signal === 'SIGKILL'),
    'a watcher that ignores SIGTERM gets one round to notice, then SIGKILL');
});

test('a group is only signalled when its leader is inside the root', async () => {
  // A descendant of the harness that chdir'd into the app must not take the harness's
  // own process group down with it.
  const root = '/tmp/bench-run/lane-four/app';
  const { proc, signals, table } = fakeProc([
    { pid: 800, cwd: `${root}/generated-app`, pgid: 42 },      // leader lives elsewhere
    { pid: 42, cwd: '/home/ubuntu/harness', pgid: 42 },
  ]);
  const result = await teardownRoot(root, { kill: (t, s) => {
    signals.push({ target: t, signal: s });
    if (t > 0) table.delete(t);
  }, proc, sleep: noSleep, self: 1 });

  assert.ok(signals.some(s => s.target === 800), 'the process inside the root is signalled by pid');
  assert.ok(!signals.some(s => s.target === -42), 'and its foreign group is left alone');
  assert.equal(result.released, true);
});

test('ownership is a path boundary, not a string prefix', () => {
  const { proc } = fakeProc([
    { pid: 10, cwd: '/tmp/dajgo-final-bench-run5/lane-a/app', pgid: 10 },
    { pid: 11, cwd: '/tmp/dajgo-final-bench-run5-1/lane-a/app', pgid: 11 },
    { pid: 12, cwd: '/tmp/dajgo-final-bench-run5', pgid: 12 },
  ]);
  const found = processesUnder('/tmp/dajgo-final-bench-run5', { proc, self: 1 });
  assert.deepEqual(found.map(f => f.pid), [10, 12],
    'run5-1 is a sibling of run5, and a startsWith() check would sweep it into the same teardown');
});

test('a harness never orders its own execution', () => {
  const { proc } = fakeProc([{ pid: 77, cwd: '/tmp/run/app', pgid: 77 }]);
  assert.deepEqual(processesUnder('/tmp/run', { proc, self: 77 }), [],
    'the orchestrator runs with its cwd wherever it likes; killing itself ends the manifest too');
});

// --- the real wiring ---------------------------------------------------------
// The unit tests above prove the ledger behaves; they cannot prove orchestrate.mjs
// uses it. That gap is exactly how the original defect survived review -- the manifest
// code was correct and ran in a place the suite did not always reach -- so this drives
// the real binary and reads the real file off disk.
//
// Lanes are pointed at materials that do not exist, so each one blocks in milliseconds
// without generating an app. What is under test is the suite loop, not the pipeline.
test('orchestrate writes a partial manifest per settled lane and clears it at the end', async () => {
  const dir = mkdtempSync(path.join(os.tmpdir(), 'bench-orchestrate-'));
  try {
    const outRoot = path.join(dir, 'out');
    const planDir = path.join(dir, 'plan');       // deliberately empty: every lane blocks
    mkdirSync(planDir, { recursive: true });
    const manifestFile = path.join(outRoot, 'manifest.json');

    const child = spawn(process.execPath, [
      path.join(REPO, 'bench/orchestrate.mjs'),
      '--repo', REPO, '--out', outRoot, '--plan-dir', planDir,
      '--lanes', 'lane-alpha,lane-beta',
      // Enough of a stagger that the first lane is on disk while the second is waiting,
      // which is the state the old code had no way to represent.
      '--stagger-ms', '2500', '--no-browser',
    ], { stdio: ['ignore', 'pipe', 'pipe'] });
    const exited = new Promise(resolve => child.on('close', resolve));

    let midRun = null;
    for (let attempt = 0; attempt < 100 && midRun === null; attempt += 1) {
      await new Promise(resolve => setTimeout(resolve, 50));
      try {
        const seen = JSON.parse(readFileSync(manifestFile, 'utf8'));
        if (seen.lanes.length === 1) midRun = seen;
      } catch { /* not written yet, or being renamed into place */ }
    }
    assert.ok(midRun, 'a manifest exists while the suite is still running');
    assert.equal(midRun.partial, true, 'and says it is not the whole suite yet');
    assert.equal(midRun.lanes[0].label, 'lane-alpha');
    assert.equal(midRun.repo.path, REPO, 'the base facts are on disk from the first write');
    assert.ok(Array.isArray(midRun.lanes[0].artifacts),
      'a lane settles with its own evidence list, not one built after every lane finishes');

    await exited;
    const final = JSON.parse(readFileSync(manifestFile, 'utf8'));
    assert.equal(final.partial, false, 'a suite that ran to completion says so');
    assert.deepEqual(final.lanes.map(l => l.label), ['lane-alpha', 'lane-beta']);
    assert.equal(final.suite.blocked, 2, 'both lanes blocked on missing materials');
    assert.equal(final.suite.status, 'blocked');
    assert.ok(final.finishedAt && final.suiteMs >= 0, 'finish() carries the closing facts');
  } finally {
    rmSync(dir, { recursive: true, force: true });
  }
});
