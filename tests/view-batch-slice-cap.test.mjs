import assert from 'node:assert/strict';
import test from 'node:test';
import { selectViewBatch } from '../packages/shared/scripts/generation-governance.mjs';

// The memorial plan that stalled: 16 Views over 6 families, in app-definition order,
// which interleaves the families rather than grouping them.
const familyPlan = {
  families: [
    { id: 'ops-1', implementationPath: 'families/ops-1.tsx' },
    { id: 'dossier-1', implementationPath: 'families/dossier-1.tsx' },
    { id: 'catalog-1', implementationPath: 'families/catalog-1.tsx' },
    { id: 'intake-1', implementationPath: 'families/intake-1.tsx' },
  ],
  assignments: [
    { viewId: 'home', familyId: 'ops-1' },
    { viewId: 'memorial', familyId: 'dossier-1' },
    { viewId: 'photos', familyId: 'catalog-1' },
    { viewId: 'memories', familyId: 'ops-1' },
    { viewId: 'comments', familyId: 'ops-1' },
    { viewId: 'submit-photo', familyId: 'intake-1' },
    { viewId: 'tribute-wall', familyId: 'ops-1' },
    { viewId: 'tributes', familyId: 'intake-1' },
  ],
};
const ORDER = [
  'home', 'memorial', 'photos', 'memories', 'comments',
  'submit-photo', 'tribute-wall', 'tributes',
];

test('never leases more slices than the cap', () => {
  const leased = selectViewBatch({ pendingViewIds: ORDER, familyPlan });
  const slices = new Set(
    leased.map(v => familyPlan.assignments.find(a => a.viewId === v).familyId),
  );
  assert.equal(slices.size, 2);
});

test('skips past an out-of-cap slice to fill the batch from admitted ones', () => {
  // `photos` (catalog-1) is skipped, but ops-1 Views after it still come along --
  // stopping at the first out-of-cap View is what left siblings stranded.
  assert.deepEqual(selectViewBatch({ pendingViewIds: ORDER, familyPlan }), [
    'home', 'memorial', 'memories', 'comments', 'tribute-wall',
  ]);
});

test('keeps every View of a family in one lease', () => {
  const leased = new Set(selectViewBatch({ pendingViewIds: ORDER, familyPlan }));
  const opsViews = familyPlan.assignments.filter(a => a.familyId === 'ops-1').map(a => a.viewId);
  assert.ok(opsViews.every(v => leased.has(v)));
});

test('the View cap still binds', () => {
  const wide = {
    families: [{ id: 'f', implementationPath: 'f.tsx' }],
    assignments: Array.from({ length: 12 }, (_, i) => ({ viewId: `v${i}`, familyId: 'f' })),
  };
  const leased = selectViewBatch({
    pendingViewIds: wide.assignments.map(a => a.viewId),
    familyPlan: wide,
  });
  assert.equal(leased.length, 8);
});

test('families sharing one file count as one slice', () => {
  const shared = {
    families: [
      { id: 'a', implementationPath: 'shared.tsx' },
      { id: 'b', implementationPath: 'shared.tsx' },
      { id: 'c', implementationPath: 'c.tsx' },
      { id: 'd', implementationPath: 'd.tsx' },
    ],
    assignments: [
      { viewId: 'v1', familyId: 'a' },
      { viewId: 'v2', familyId: 'b' },
      { viewId: 'v3', familyId: 'c' },
      { viewId: 'v4', familyId: 'd' },
    ],
  };
  assert.deepEqual(
    selectViewBatch({ pendingViewIds: ['v1', 'v2', 'v3', 'v4'], familyPlan: shared }),
    ['v1', 'v2', 'v3'],
  );
});

test('an unassigned View rides along instead of blocking the lease forever', () => {
  assert.deepEqual(
    selectViewBatch({ pendingViewIds: ['orphan'], familyPlan }),
    ['orphan'],
  );
});

test('leases one View rather than nothing when the first slice is over cap', () => {
  assert.deepEqual(
    selectViewBatch({ pendingViewIds: ['home', 'memorial'], familyPlan, maxSlices: 0 }),
    ['home'],
  );
});
