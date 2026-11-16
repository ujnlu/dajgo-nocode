import assert from 'node:assert/strict';
import test from 'node:test';
import { protectedContractPathsForBatch } from '../packages/shared/scripts/manus-app-workflow.mjs';

// A leased product file cannot also be a byte-frozen contract file: refining it
// fails BUSINESS_CONTRACT_CHANGED_DURING_VISUAL_REFINEMENT and restoring it fails
// VISUAL_REFINEMENT_REQUIRED, so complete-batch deadlocks with no legal move.

test('the shared Home shell is not frozen while a family is leased to write it', () => {
  const paths = protectedContractPathsForBatch(['client/src/pages/Home.tsx']);
  assert.equal(paths.includes('client/src/pages/Home.tsx'), false);
  assert.deepEqual(paths, [
    'client/src/runtime/app-contract.ts',
    'client/src/runtime/home-runtime.ts',
    'client/src/runtime/public-home-runtime.ts',
  ]);
});

test('runtime contract modules stay frozen because no family can implement them', () => {
  const paths = protectedContractPathsForBatch([
    'client/src/pages/families/PortalHome.tsx',
    'client/src/pages/families/Memorials.tsx',
  ]);
  assert.deepEqual(paths, [
    'client/src/runtime/app-contract.ts',
    'client/src/runtime/home-runtime.ts',
    'client/src/runtime/public-home-runtime.ts',
    'client/src/pages/Home.tsx',
  ]);
});

test('a batch that leases nothing freezes every contract surface', () => {
  assert.equal(protectedContractPathsForBatch().length, 4);
  assert.equal(protectedContractPathsForBatch([]).length, 4);
});
