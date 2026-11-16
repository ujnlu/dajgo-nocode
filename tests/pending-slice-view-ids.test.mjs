import assert from 'node:assert/strict';
import test from 'node:test';
import { pendingSliceViewIds } from '../packages/shared/scripts/manus-app-workflow.mjs';

// The failure this reproduces: family-intake-1 owned five Views, batch 2 leased four,
// and the fifth (admin-deceased-form) was named nowhere in that batch's checklist.
const familyPlan = {
  families: [
    { id: 'family-intake-1', implementationPath: 'client/src/pages/families/family-intake-1.tsx', renderKey: 'family:intake-1' },
    { id: 'family-catalog-1', implementationPath: 'client/src/pages/families/family-catalog-1.tsx', renderKey: 'family:catalog-1' },
  ],
  assignments: [
    { viewId: 'submit-photo', familyId: 'family-intake-1' },
    { viewId: 'submit-memory', familyId: 'family-intake-1' },
    { viewId: 'submit-comment', familyId: 'family-intake-1' },
    { viewId: 'tributes', familyId: 'family-intake-1' },
    { viewId: 'admin-deceased-form', familyId: 'family-intake-1' },
    { viewId: 'photos', familyId: 'family-catalog-1' },
  ],
};

test('names the family View this batch did not lease', () => {
  assert.deepEqual(
    pendingSliceViewIds(familyPlan, 'client/src/pages/families/family-intake-1.tsx', new Set([
      'submit-photo', 'submit-memory', 'submit-comment', 'tributes',
    ])),
    ['admin-deceased-form'],
  );
});

test('never names a View another slice owns', () => {
  assert.deepEqual(
    pendingSliceViewIds(familyPlan, 'client/src/pages/families/family-catalog-1.tsx', new Set(['submit-photo'])),
    ['photos'],
  );
});

test('a fully leased slice has nothing to carry forward', () => {
  assert.deepEqual(
    pendingSliceViewIds(familyPlan, 'client/src/pages/families/family-catalog-1.tsx', new Set(['photos'])),
    [],
  );
});

// Two families sharing one path: a View leased under either of them is not pending.
test('counts every owner of a shared slice', () => {
  const shared = {
    families: [
      { id: 'a', implementationPath: 'shared.tsx' },
      { id: 'b', implementationPath: 'shared.tsx' },
    ],
    assignments: [
      { viewId: 'v1', familyId: 'a' },
      { viewId: 'v2', familyId: 'b' },
      { viewId: 'v3', familyId: 'b' },
    ],
  };
  assert.deepEqual(pendingSliceViewIds(shared, 'shared.tsx', new Set(['v1', 'v2'])), ['v3']);
});
