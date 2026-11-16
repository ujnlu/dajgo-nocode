import assert from 'node:assert/strict';
import test from 'node:test';
import { compactWorkflowCommandResult } from '../packages/shared/scripts/manus-app-workflow.mjs';

// Third recorded instance of `{"status":"failed","errors":[]}` reaching the model.
// The previous two were fixed one keep-list at a time; both comments are still in
// the source. A failure that names no cause sends the repair phase to guess at
// product files, so the shape itself has to be impossible to ship.

test('a failed result with no cause is never shipped silently', () => {
  const compacted = compactWorkflowCommandResult('complete-release', {
    status: 'failed',
    retryCommand: 'node workflow.mjs collect-browser-qa /app http://127.0.0.1:4183',
    instruction: 'Run context-brief once.',
  });

  assert.match(compacted.errors[0], /^WORKFLOW_FAILURE_CAUSE_MISSING: complete-release/u);
  // It must name itself as a workflow defect, or the repair phase edits product
  // files trying to satisfy a gate that never spoke.
  assert.match(compacted.errors[0], /workflow defect, not a product defect/u);
});

test('errors is not manufactured for producers that report through problems', () => {
  const compacted = compactWorkflowCommandResult('complete-release', {
    status: 'failed',
    problems: ['desktop.serverErrors: 404 / -- Not Found'],
    retryCommand: 'x',
    instruction: 'y',
  });

  assert.deepEqual(compacted.problems, ['desktop.serverErrors: 404 / -- Not Found']);
  assert.equal('errors' in compacted, false, 'an absent errors field must stay absent');
});

test('a real cause on any channel passes through untouched', () => {
  for (const channel of ['errors', 'problems', 'diagnostics', 'blockers']) {
    const compacted = compactWorkflowCommandResult('finalize', {
      status: 'failed',
      [channel]: [{ code: 'REAL', message: 'a stated cause' }],
    });
    assert.ok(
      JSON.stringify(compacted).includes('a stated cause'),
      `${channel} must survive compaction`,
    );
    assert.doesNotMatch(JSON.stringify(compacted), /CAUSE_MISSING/u);
  }
});

test('passing results are untouched', () => {
  const compacted = compactWorkflowCommandResult('complete-release', {
    status: 'released',
    releaseReady: true,
  });

  assert.equal(compacted.status, 'released');
  assert.doesNotMatch(JSON.stringify(compacted), /CAUSE_MISSING/u);
});
