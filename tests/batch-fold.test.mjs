import assert from 'node:assert/strict';
import test from 'node:test';
import { foldedBatchContinuation } from '../packages/shared/scripts/manus-app-workflow.mjs';

// Machine-only step fold (SOURCES.md): completing a middle batch returns the
// next lease in the same result, saving one command round per middle batch.

test('a successful lease is folded into the completion result', async () => {
  const folded = await foldedBatchContinuation({
    completed: { status: 'completed', implemented: 6, remaining: 5 },
    resolvedRoot: '/tmp/app',
    nextBatch: async () => ({
      schemaVersion: 1,
      phase: 'implementation',
      status: 'leased',
      batchNumber: 3,
      viewIds: ['view-a', 'view-b'],
      remainingAfterLease: 3,
      implementationBriefPath: '.manus/current-implementation-brief.json',
      allowedReads: ['.manus/current-implementation-brief.json'],
      allowedWrites: ['client/src/pages/families/A.tsx'],
      instruction: 'Implement the leased Views.',
    }),
  });
  assert.deepEqual(folded.completedBatch, { implemented: 6, remaining: 5 });
  assert.equal(folded.implementationBriefPath, '.manus/current-implementation-brief.json');
  assert.deepEqual(folded.viewIds, ['view-a', 'view-b']);
  assert.match(folded.instruction, /do not run next-batch separately/u);
  assert.match(folded.instruction, /Implement the leased Views/u);
});

test('a lease failure falls back to the explicit next-batch command', async () => {
  const folded = await foldedBatchContinuation({
    completed: { status: 'completed', implemented: 6, remaining: 5 },
    resolvedRoot: '/tmp/app',
    nextBatch: async () => {
      throw new Error('PLANNING_STALE: refresh required');
    },
  });
  assert.equal(folded.status, 'completed');
  assert.equal(folded.nextAction, 'next-batch');
  assert.match(folded.nextCommand, /next-batch "\/tmp\/app"/u);
});
