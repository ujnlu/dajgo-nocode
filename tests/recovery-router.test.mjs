import assert from 'node:assert/strict';
import { execFile } from 'node:child_process';
import { mkdtemp, readFile, rm } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import path from 'node:path';
import test from 'node:test';
import { fileURLToPath } from 'node:url';
import { promisify } from 'node:util';
import {
  nextRecoveryState,
  routeCheckRequest,
  routeRecovery,
  uniqueRecoveryDiagnostics,
} from '../packages/shared/scripts/recovery-router.mjs';
import { checkManusApp } from '../packages/shared/scripts/manus-app-workflow.mjs';

// Central recovery routing (SOURCES.md): stable channels, bounded terminal
// codes, fingerprint-based strategy switch, and no self-scheduling unknown
// check categories.

test('a terminal boundary stops the loop and names the concrete cause', () => {
  const routed = routeRecovery({
    diagnostics: [
      { code: 'BUILD_FAILED', category: 'build', message: 'tsc exited with 2' },
      { code: 'DATABASE_CAPABILITY_REQUIRED', category: 'runtime', message: 'no platform target' },
    ],
    appRoot: '/tmp/app',
  });
  assert.equal(routed.mode, 'terminal');
  assert.equal(routed.nextCommand, null);
  assert.match(routed.instruction, /DATABASE_CAPABILITY_REQUIRED/u);
});

test('budget exhaustion routes to aggregate delivery, never more repair', () => {
  const routed = routeRecovery({
    diagnostics: [{ code: 'EXECUTION_BUDGET_EXCEEDED', category: 'build', message: 'used 1/1' }],
    appRoot: '/tmp/app',
  });
  assert.equal(routed.mode, 'deliver');
  assert.match(routed.nextCommand, /complete-release/u);
  assert.doesNotMatch(routed.nextCommand, /check/u);
});

test('a non-converging repair switches strategy and never reads as a spent budget', () => {
  const routed = routeRecovery({
    diagnostics: [{
      code: 'REPAIR_NOT_CONVERGING',
      category: 'verify',
      message: 'routeStateFailures went 3 repair rounds without getting smaller',
    }],
    appRoot: '/tmp/app',
  });

  assert.equal(routed.mode, 'strategy-switch');
  assert.match(routed.instruction, /not getting smaller/u);
  // The distinction the whole verdict rests on: what ran out is evidence that the run
  // is working, not an allowance of repairs it was issued.
  assert.match(routed.instruction, /Nothing here limits how many repairs/u);
});

test('the third unchanged fingerprint switches strategy instead of retrying', () => {
  const diagnostics = [{ code: 'VERIFY_FAILED', category: 'verify', message: 'inert button' }];
  const first = routeRecovery({ diagnostics, repeatedFingerprintCount: 0, appRoot: '/tmp/app' });
  assert.equal(first.mode, 'repair');
  assert.match(first.nextCommand, /check verify/u);

  const third = routeRecovery({ diagnostics, repeatedFingerprintCount: 2, appRoot: '/tmp/app' });
  assert.equal(third.mode, 'strategy-switch');
  assert.match(third.nextCommand, /complete-release/u);
});

test('unknown categories fall into the bounded verify channel', () => {
  const routed = routeRecovery({
    diagnostics: [{ code: 'SOMETHING_NEW', category: 'never-seen-before', message: 'x' }],
    appRoot: '/tmp/app',
  });
  assert.equal(routed.channel, 'business');
  assert.equal(routed.category, 'verify');
  assert.match(routed.nextCommand, /check verify/u);
});

test('channel priority: a source defect outranks product findings', () => {
  const routed = routeRecovery({
    diagnostics: [
      { code: 'UI_BROKEN', category: 'implementation', message: 'layout' },
      { code: 'ATTACHMENT_UNREADABLE', category: 'tabular-data', message: 'bad row' },
    ],
    appRoot: '/tmp/app',
  });
  assert.equal(routed.channel, 'source');
  assert.equal(routed.nextAction, 'quarantine-source-defect-and-continue');
});

test('visual diagnostics route to the visual check inside the product channel', () => {
  const routed = routeRecovery({
    diagnostics: [{ code: 'VISUAL_ADOPTION_STALE', category: 'visual', message: 'stale' }],
    appRoot: '/tmp/app',
  });
  assert.equal(routed.category, 'visual');
  assert.match(routed.nextCommand, /check visual/u);
});

test('diagnostics deduplicate and stay bounded at eight', () => {
  const repeated = Array.from({ length: 20 }, (_, index) => ({
    code: `CODE_${index % 2}`,
    category: 'verify',
    message: 'same finding',
  }));
  assert.equal(uniqueRecoveryDiagnostics(repeated).length, 2);
  const many = Array.from({ length: 20 }, (_, index) => ({
    code: `CODE_${index}`,
    category: 'verify',
    message: `finding ${index}`,
  }));
  assert.equal(uniqueRecoveryDiagnostics(many).length, 8);
});

test('browser-qa check requests redirect to complete-release', () => {
  const routed = routeCheckRequest({ requestedCategory: 'browser-qa', appRoot: '/tmp/app' });
  assert.equal(routed.mode, 'redirect');
  assert.match(routed.nextCommand, /complete-release/u);
  assert.doesNotMatch(routed.nextCommand, /check browser-qa/u);
});

test('returned commands are absolute — no $SKILL_ROOT, no bare node', () => {
  // "$SKILL_ROOT" only exists inside the bootstrap shell block; a user
  // rerunning a returned command resolves it to "/dajgo.mjs" and dies
  // (recorded production failure, SOURCES.md: absolute command handoff).
  const commands = [
    routeRecovery({
      diagnostics: [{ code: 'X', category: 'verify', message: 'x' }],
      appRoot: '/tmp/app',
    }).nextCommand,
    routeCheckRequest({ requestedCategory: 'browser-qa', appRoot: '/tmp/app' }).nextCommand,
  ];
  for (const command of commands) {
    assert.doesNotMatch(command, /SKILL_ROOT/u);
    assert.ok(command.startsWith(JSON.stringify(process.execPath)), command);
    assert.match(command, /manus-app-workflow\.mjs/u);
  }
});

test('fingerprint streaks increment on repeats and reset on change', () => {
  const first = nextRecoveryState(null, 'aaa');
  assert.deepEqual(first, { fingerprint: 'aaa', count: 1 });
  const second = nextRecoveryState(first, 'aaa');
  assert.equal(second.count, 2);
  const changed = nextRecoveryState(second, 'bbb');
  assert.deepEqual(changed, { fingerprint: 'bbb', count: 1 });
});

test('checkManusApp never echoes an unknown category back as a check command', async () => {
  const appRoot = await mkdtemp(path.join(tmpdir(), 'dajgo-recovery-'));
  try {
    const result = await checkManusApp({ appRoot, category: 'browser-qa' });
    assert.equal(result.status, 'failed');
    assert.equal(result.errors[0].code, 'CHECK_CATEGORY_INVALID');
    assert.match(result.nextCommand, /complete-release/u);
    assert.doesNotMatch(result.nextCommand, /check browser-qa/u);

    const unknown = await checkManusApp({ appRoot, category: 'made-up-gate' });
    assert.match(unknown.nextCommand, /check verify/u);
    assert.doesNotMatch(unknown.nextCommand, /made-up-gate/u);
  } finally {
    await rm(appRoot, { force: true, recursive: true });
  }
});

test('the CLI emits one compact line with the execution contract attached', async () => {
  const repoRoot = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..');
  const workflow = path.join(repoRoot, 'packages/shared/scripts/manus-app-workflow.mjs');
  const appRoot = await mkdtemp(path.join(tmpdir(), 'dajgo-recovery-cli-'));
  try {
    const { stdout } = await promisify(execFile)(
      process.execPath,
      [workflow, 'check', 'browser-qa', appRoot],
      { encoding: 'utf8' },
    ).catch(error => error);
    const lines = stdout.trim().split('\n');
    assert.equal(lines.length, 1, 'stdout must be one compact JSON line');
    const result = JSON.parse(lines[0]);
    assert.equal(result.recovery.mode, 'redirect');
    assert.match(result.nextCommand, /complete-release/u);
    assert.deepEqual(result.nextCommandExecution, {
      timeoutMs: 300000,
      allowRawPackageManagerCommands: false,
      rerunSameCommandAfterOuterTimeout: true,
    });
  } finally {
    await rm(appRoot, { force: true, recursive: true });
  }
});

test('a failed check records its fingerprint and routes one bounded repair', async () => {
  const appRoot = await mkdtemp(path.join(tmpdir(), 'dajgo-recovery-'));
  try {
    const result = await checkManusApp({
      appRoot,
      category: 'verify',
      operations: {
        verify: () => {
          throw new Error('VERIFY_FAILED: inert button in client/src/pages/Home.tsx');
        },
      },
    });
    assert.equal(result.status, 'failed');
    assert.match(result.failureFingerprint, /^[0-9a-f]{64}$/u);
    assert.equal(result.recovery.mode, 'repair');
    assert.equal(result.recovery.unchangedFingerprintRepeats, 0);
    assert.match(result.nextCommand, /check verify/u);
    const state = JSON.parse(
      await readFile(path.join(appRoot, '.manus/recovery-state.json'), 'utf8'),
    );
    assert.equal(state.fingerprint, result.failureFingerprint);
    assert.equal(state.count, 1);
  } finally {
    await rm(appRoot, { force: true, recursive: true });
  }
});
