import assert from 'node:assert/strict';
import test from 'node:test';
import { parseCommandJson } from '../packages/shared/scripts/bootstrap-selection.mjs';
import { compactWorkflowCommandResult } from '../packages/shared/scripts/manus-app-workflow.mjs';

test('parseCommandJson recovers the JSON result from a nonzero-exit command', () => {
  const blocked = { schemaVersion: 1, phase: 'preflight', status: 'blocked' };
  const failing = () => {
    const error = new Error('Command failed: node preflight');
    error.stdout = `${JSON.stringify(blocked)}\n`;
    error.stderr = '';
    throw error;
  };
  assert.deepEqual(parseCommandJson(failing, 'node', [], {}), blocked);
});

test('parseCommandJson surfaces child stderr when no JSON is recoverable', () => {
  const failing = () => {
    const error = new Error('Command failed: node scaffold');
    error.stdout = '';
    error.stderr = 'TypeError: boom at create-vite-app.mjs:42';
    throw error;
  };
  assert.throws(
    () => parseCommandJson(failing, 'node', [], {}),
    /Command failed: node scaffold\nTypeError: boom at create-vite-app\.mjs:42/u,
  );
});

test('parseCommandJson passes successful output through untouched', () => {
  const ok = () => '{"status":"ready"}';
  assert.deepEqual(parseCommandJson(ok, 'node', [], {}), { status: 'ready' });
});

test('blocked workflow results keep their grouped blockers through compaction', () => {
  const compacted = compactWorkflowCommandResult('preflight', {
    schemaVersion: 1,
    phase: 'preflight',
    status: 'blocked',
    nextAction: 'stop-and-report-bootstrap-blocker',
    blockers: [
      { code: 'REQUIREMENT_DOMAIN_GAP', count: 12, requirementIds: ['prompt-1'], example: 'REQUIREMENT_DOMAIN_GAP: …' },
    ],
    blockerCount: 12,
    omittedBlockerKinds: 0,
  });
  assert.equal(compacted.status, 'blocked');
  assert.equal(compacted.blockers?.[0]?.code, 'REQUIREMENT_DOMAIN_GAP');
  assert.equal(compacted.blockerCount, 12);
});
