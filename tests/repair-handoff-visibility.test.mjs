import assert from 'node:assert/strict';
import { mkdtemp, rm } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import path from 'node:path';
import test from 'node:test';
import {
  compactWorkflowCommandResult,
  completeReleaseLifecycle,
} from '../packages/shared/scripts/manus-app-workflow.mjs';

// A recorded production failure: browser QA scoped a bounded repair contract for the
// failing identity and business-action audits, but `complete-release` dropped the
// `repair` key in compaction and replaced its handoff with a generic "repair the
// listed problems". With no contract in view the repair turn authored its own repair
// request from the printed `problems` and ran begin-repair, which the skill forbids
// and the gate rejected as REPAIR_REQUEST_INVALID.
const PROBLEMS = [
  'desktop.identityFailures: missing-active-role-projection:admin,content_manager',
  'desktop.unverifiedBusinessActionTargets: digital-memorial-operations-dashboard:新增逝者02',
];

function scopedRepairResult(appRoot) {
  return {
    status: 'failed',
    observationStatus: 'failed',
    observationPath: path.join(appRoot, '.manus/browser-observation.json'),
    problems: PROBLEMS,
    repair: {
      status: 'repair-scoped',
      contractPath: path.join(appRoot, '.manus/active-repair.json'),
      contract: {
        mode: 'local',
        issue: PROBLEMS[0],
        affected: {
          surfaces: ['digital-memorial-operations-dashboard'],
          entities: [],
          actions: [],
          queries: [],
          workflows: [],
        },
        budgets: { maxToolCalls: 12 },
        gates: { must: ['affected-business-contract'] },
      },
    },
    retryCommand: 'node collector collect-browser-qa app http://127.0.0.1:4183',
    instruction:
      'Run context-brief once. Aggregate every listed diagnostic by affected file and '
      + 'failure fingerprint, then use one repair phase per file for the bounded contract '
      + 'slice. Never retry between edits. Execute retryCommand exactly once only after the '
      + 'whole batch is complete. If the same fingerprint remains, regroup the root cause '
      + 'before another edit. Do not author a repair request or inspect validator source.',
  };
}

test('a scoped repair contract keeps its handoff through complete-release', async () => {
  const appRoot = await mkdtemp(path.join(tmpdir(), 'dajgo-repair-handoff-'));
  try {
    const result = await completeReleaseLifecycle(appRoot, {
      finalize: async () => ({ status: 'browser-qa-required' }),
      runBrowserQa: async () => scopedRepairResult(appRoot),
    });

    assert.equal(result.status, 'failed');
    assert.match(result.instruction, /Do not author a repair request/u);
    assert.match(result.instruction, /bounded contract/u);
    // The lifecycle still owns the retry: the collector's preview is gone.
    assert.match(result.retryCommand, /complete-release/u);
    assert.match(result.instruction, /Do not run collect-browser-qa directly/u);
  } finally {
    await rm(appRoot, { force: true, recursive: true });
  }
});

test('the bounded repair slice survives compaction on both commands', () => {
  const appRoot = '/tmp/app';
  for (const command of ['complete-release', 'collect-browser-qa']) {
    const compact = compactWorkflowCommandResult(command, scopedRepairResult(appRoot));

    assert.equal(compact.repair.status, 'repair-scoped', command);
    assert.equal(compact.repair.contractPath, path.join(appRoot, '.manus/active-repair.json'));
    assert.equal(compact.repair.mode, 'local');
    assert.deepEqual(compact.repair.affected.surfaces, ['digital-memorial-operations-dashboard']);
    // The contract body lives at contractPath; replaying it here would spend the
    // repair turn's context on what one read already covers.
    assert.equal(compact.repair.contract, undefined, command);
  }
});

test('a collecting pool reports how far the audit still has to run', () => {
  const compact = compactWorkflowCommandResult('collect-browser-qa', {
    status: 'collecting',
    observationStatus: 'failed',
    problems: PROBLEMS,
    repair: {
      status: 'collecting',
      poolPath: '/tmp/app/.manus/repair-issue-pool.json',
      issueBatch: { remaining: 18, ordinary: [] },
    },
    instruction: 'Continue the bounded audit without source edits.',
  });

  assert.equal(compact.repair.status, 'collecting');
  assert.equal(compact.repair.poolPath, '/tmp/app/.manus/repair-issue-pool.json');
  assert.equal(compact.repair.remaining, 18);
});
