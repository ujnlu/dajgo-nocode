import assert from 'node:assert/strict';
import test from 'node:test';
import {
  browserQaStepTimings,
  compactWorkflowCommandResult,
  stageTimings,
} from '../packages/shared/scripts/manus-app-workflow.mjs';

// Two rounds of "why is this slow" were answered by reading source and guessing,
// because a run recorded startedAt and never an end: the cost report counted calls,
// tokens and credits, and no wall clock at all. A pipeline that cannot say where its
// own time went cannot be optimised except by guesswork.

const STAGES = {
  install: { durationMs: 0, replayed: true },
  visual: { durationMs: 1_200 },
  test: { durationMs: 9_400 },
  build: { durationMs: 41_800 },
  verify: { durationMs: 3_100 },
  'browser-qa': { durationMs: 96_500 },
};

test('the profile names the expensive stages, worst first', () => {
  const timings = stageTimings(STAGES);

  assert.equal(timings.totalMs, 152_000);
  assert.deepEqual(
    timings.slowest.map(entry => entry.stage),
    ['browser-qa', 'build', 'test', 'verify', 'visual'],
  );
});

test('a replayed stage is named as reused rather than counted as fast work', () => {
  const timings = stageTimings(STAGES);

  assert.deepEqual(timings.replayed, ['install']);
  assert.equal(
    timings.slowest.some(entry => entry.stage === 'install'),
    false,
    'a zero-cost replay must not occupy a slot in the profile',
  );
});

test('a run with no measured stage reports nothing rather than an empty shell', () => {
  assert.equal(stageTimings({}), null);
  assert.equal(stageTimings(undefined), null);
  assert.equal(stageTimings({ verify: { status: 'passed' } }), null);
});

test('timings survive compaction onto the result the reader receives', () => {
  const compacted = compactWorkflowCommandResult('complete-release', {
    status: 'failed',
    errors: [{ code: 'X', message: 'y' }],
    timings: stageTimings(STAGES),
  });

  assert.equal(compacted.timings.slowest[0].stage, 'browser-qa');
});

// `stageTimings` answers "which pipeline stage was slow" and stops at one line for
// `browser-qa`. `browserQaStepTimings` reshapes the per-viewport breakdown
// `collectViewport` records (browser-qa-collector.mjs's `stepTimingsMs`) into that
// same profile, so which audit inside that one stage was the expensive one is
// answered the same way instead of requiring a read of browser-observation.json.
const OBSERVATION = {
  desktop: {
    stepTimingsMs: {
      'rendered-state': 400,
      'contract-navigation': 2_100,
      'contract-mutations': 18_600,
      'contract-roles': 900,
      flows: 3_000,
      totalMs: 25_000,
    },
  },
  mobile: {
    stepTimingsMs: {
      'rendered-state': 350,
      'contract-navigation': 1_800,
      'contract-mutations': 16_400,
      'contract-roles': 850,
      flows: 2_600,
      totalMs: 22_000,
    },
  },
};

test('the browser-qa profile names the expensive audit and its viewport, worst first', () => {
  const timings = browserQaStepTimings(OBSERVATION);

  // Each viewport's own steps sum to its recorded totalMs (25_000 desktop, 22_000
  // mobile); the profile's totalMs is both viewports' steps combined, `totalMs`
  // itself excluded so it is not summed into its own total.
  assert.equal(timings.totalMs, 47_000);
  assert.equal(timings.slowest[0].stage, 'desktop:contract-mutations');
  assert.equal(timings.slowest[1].stage, 'mobile:contract-mutations');
});

test('the per-viewport totalMs is excluded so it cannot double as a slowest step', () => {
  const timings = browserQaStepTimings(OBSERVATION);

  assert.equal(timings.slowest.some(entry => entry.stage.endsWith(':totalMs')), false);
});

test('a viewport that was skipped (deferred or pending) contributes nothing rather than throwing', () => {
  const timings = browserQaStepTimings({
    desktop: { stepTimingsMs: { 'contract-mutations': 5_000, totalMs: 5_000 } },
    mobile: { scopeStatus: 'pending-desktop-pass', completed: false },
  });

  assert.equal(timings.totalMs, 5_000);
  assert.equal(timings.slowest[0].stage, 'desktop:contract-mutations');
});

test('an observation with no recorded step timings reports nothing rather than an empty shell', () => {
  assert.equal(browserQaStepTimings({ desktop: {}, mobile: {} }), null);
  assert.equal(browserQaStepTimings(undefined), null);
});
