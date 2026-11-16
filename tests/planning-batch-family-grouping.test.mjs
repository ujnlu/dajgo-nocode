import assert from 'node:assert/strict';
import test from 'node:test';

import {
  authoredPlanningFromRows,
  groupPendingViews,
  planningResponseRows,
} from '../packages/shared/scripts/bootstrap-selection.mjs';
import { LARGE_APP_FAMILY_RANGE, LARGE_APP_LEAF_VIEW_COUNT } from '../packages/shared/scripts/page-family-plan.mjs';

// A JSONL planning response carries one row per View, and every row used to become
// its own family. The plan gate demands 6-10 families at or above the large-app
// threshold, so a 16-View app could never converge: the repair loop could re-word
// rows but had no field to regroup them with, and the run died after three attempts
// on PAGE_FAMILY_PLAN_INVALID. Rows now name their family.

const VIEW_TYPES = [
  'Dashboard', 'EntityList', 'EntityForm', 'EntityDetail', 'KanbanBoard',
  'CalendarView', 'GalleryView', 'ChartView', 'PermissionView', 'InventoryView',
];

function views(count) {
  return Array.from({ length: count }, (_unused, index) => ({
    viewId: `view-${index + 1}`,
    viewType: VIEW_TYPES[index % VIEW_TYPES.length],
    semanticVariant: `variant-${index + 1}`,
  }));
}

function brief(count) {
  return {
    pageFamilies: { status: 'pending', template: { views: views(count) } },
    fixtures: { status: 'complete' },
  };
}

function batchFor(count) {
  return { apps: [{ audience: 'toc', brief: { pageFamilies: { views: views(count) } } }] };
}

test('a small app keeps one family per View', () => {
  const groups = groupPendingViews(views(4));
  assert.equal(groups.length, 4);
  assert.deepEqual(groups.map(group => group.id), [
    'family-view-1', 'family-view-2', 'family-view-3', 'family-view-4',
  ]);

  const rows = planningResponseRows(brief(4), { audience: 'toc' });
  assert.equal(rows.length, 4);
  assert.deepEqual(rows.map(row => row.familyId), [
    'family-view-1', 'family-view-2', 'family-view-3', 'family-view-4',
  ]);

  const plan = authoredPlanningFromRows(rows, batchFor(4)).apps[0].response.pageFamilies;
  assert.equal(plan.families.length, 4);
  assert.deepEqual(plan.families.map(family => family.renderKey), [
    'family:view-1', 'family:view-2', 'family:view-3', 'family:view-4',
  ]);
});

test('a large app groups Views into the 6-10 families the plan gate requires', () => {
  const count = LARGE_APP_LEAF_VIEW_COUNT + 3;
  const groups = groupPendingViews(views(count));
  assert.ok(groups.length >= LARGE_APP_FAMILY_RANGE.min, `${groups.length} families is below the minimum`);
  assert.ok(groups.length <= LARGE_APP_FAMILY_RANGE.max, `${groups.length} families is above the maximum`);
  assert.deepEqual(
    groups.flatMap(group => group.views.map(view => view.viewId)).sort(),
    views(count).map(view => view.viewId).sort(),
  );
});

test('grouped rows round-trip into one family per group with every View assigned once', () => {
  const count = LARGE_APP_LEAF_VIEW_COUNT + 3;
  const rows = planningResponseRows(brief(count), { audience: 'toc' });
  assert.equal(rows.length, count, 'one row per View, whatever the grouping');

  const plan = authoredPlanningFromRows(rows, batchFor(count)).apps[0].response.pageFamilies;
  assert.ok(plan.families.length >= LARGE_APP_FAMILY_RANGE.min);
  assert.ok(plan.families.length <= LARGE_APP_FAMILY_RANGE.max);
  assert.equal(plan.assignments.length, count);
  assert.equal(new Set(plan.assignments.map(item => item.viewId)).size, count);

  for (const family of plan.families) {
    const assigned = plan.assignments.filter(item => item.familyId === family.id);
    assert.deepEqual(
      family.reusableRegions,
      assigned.map(item => item.viewId),
      `family ${family.id} must render exactly the Views assigned to it`,
    );
    // The plan gate rejects a semantic variant reused inside one family.
    const variantIds = family.semanticVariants.map(variant => variant.id);
    assert.equal(new Set(variantIds).size, variantIds.length, `family ${family.id} reuses a semantic variant`);
    for (const assignment of assigned) {
      assert.ok(
        variantIds.includes(assignment.semanticVariant),
        `family ${family.id} does not declare ${assignment.semanticVariant}`,
      );
    }
  }
});

test('a row without a familyId still becomes its own family', () => {
  const rows = planningResponseRows(brief(3), { audience: 'toc' })
    .map(({ familyId: _familyId, ...row }) => row);
  const plan = authoredPlanningFromRows(rows, batchFor(3)).apps[0].response.pageFamilies;
  assert.deepEqual(plan.families.map(family => family.id), [
    'family-view-1', 'family-view-2', 'family-view-3',
  ]);
});
