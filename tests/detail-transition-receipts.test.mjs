import assert from 'node:assert/strict';
import test from 'node:test';
import { readFile } from 'node:fs/promises';

import {
  businessActionTargetKey,
  businessActionTargetsFromControl,
  stateTransitionSurfaceKind,
  viewRequiresStateTransitionInspection,
  DETAIL_TRANSITION_CONTROL_SELECTOR,
  ENABLED_DETAIL_TRANSITION_CONTROL_SELECTOR,
} from '../packages/shared/scripts/browser-qa-collector.mjs';

// Measured on run7's freediving school (`lane-prd-1-toc-freediving`): mobile reported
// `unverifiedBusinessActionTargets: ['booking-detail:transition:确认预约',
// 'booking-detail:transition:取消预约']` against `lifecycle-stepper.tsx:115`, and desktop
// reported none of it -- not because desktop was healthier, but because `TrialBooking` is
// a `mode: 'empty-state'` entity and the desktop pass browsed the detail page before its
// own create probe had made the first record. Two viewports, identical
// `verifiedBusinessActionTargets`, one data race.
//
// The control itself is legitimate: `entity-detail-view.tsx` draws the stepper off the
// entity's lifecycle machine, so a View declaring `actions: ['update','delete']` still
// renders transition pills. The gate below decided otherwise and no audit ever pressed
// them, which is a release blocker with no page-side remedy short of deleting a working
// control.

test('a detail View carrying a lifecycle is inspected for transition controls', () => {
  const bookingDetail = {
    id: 'booking-detail',
    type: 'EntityDetail',
    entity: 'TrialBooking',
    actions: ['update', 'delete'],
  };
  assert.equal(viewRequiresStateTransitionInspection(bookingDetail), true);
  // The shapes that already worked keep working.
  assert.equal(viewRequiresStateTransitionInspection({ id: 'b', type: 'KanbanBoard' }), true);
  assert.equal(
    viewRequiresStateTransitionInspection({ id: 'q', type: 'EntityList', actions: ['approve'] }),
    true,
  );
});

// The negative half, and the reason this is a type test rather than "inspect everything":
// a plain list showing a status column draws no transition control, and inspecting it
// would invent `state-transition:<view>:missing-control` against a correct page.
test('a list that only displays state is not inspected', () => {
  assert.equal(
    viewRequiresStateTransitionInspection({ id: 'tasks', type: 'EntityList', actions: ['create', 'update', 'delete'] }),
    false,
  );
  assert.equal(viewRequiresStateTransitionInspection(null), false);
  assert.equal(viewRequiresStateTransitionInspection('EntityDetail'), false);
});

// `entity-detail-view` and `record-detail-dialog` both put the stepper under
// `[data-record-detail]`, outside the `[data-record-id]` rows beside it. The old search
// only ever looked *inside* a record, which is how run7's kanban produced
// `state-transition:booking-pipeline:missing-control` against a board whose transition
// controls live in the dialog a card opens.
test('the detail surface is preferred over the record-scoped search', () => {
  assert.equal(
    stateTransitionSurfaceKind({ detailControls: 2, detailStepperStates: 5, recordCount: 3 }),
    'detail',
  );
  // No stepper anywhere: the record-scoped search is still the right one.
  assert.equal(
    stateTransitionSurfaceKind({ detailControls: 0, detailStepperStates: 0, recordCount: 4 }),
    'record',
  );
});

// A stepper whose selected record has no outgoing edge draws no button. That is a correct
// page, the visible audit skips the disabled pills too, and there is nothing to press --
// so it must not fall through to the record-scoped search and be accused of a missing
// control.
test('a drawn stepper with no available edge is neither pressed nor accused', () => {
  assert.equal(
    stateTransitionSurfaceKind({ detailControls: 0, detailStepperStates: 5, recordCount: 3 }),
    'none',
  );
  assert.equal(
    stateTransitionSurfaceKind({ detailControls: 0, detailStepperStates: 0, recordCount: 0 }),
    'none',
  );
});

test('surface classification counts enabled detail controls, not permission explanations', async () => {
  const source = await readFile(
    new URL('../packages/shared/scripts/browser-qa-collector.mjs', import.meta.url),
    'utf8',
  );
  const audit = source.slice(
    source.indexOf('async function inspectStateTransitionControls('),
    source.indexOf('async function inspectContractMutationSurfaces('),
  );
  assert.match(audit, /const detailControls = surface\.locator\(ENABLED_DETAIL_TRANSITION_CONTROL_SELECTOR\);/u);
  assert.match(audit, /detailControls: await detailControls\.count\(\)/u,
    'a role with only disabled pills has no command to exercise and no missing control');
  assert.doesNotMatch(audit, /detailControls: await surface\.locator\(DETAIL_TRANSITION_CONTROL_SELECTOR\)\.count\(\)/u);
});

// The receipt has to be keyed exactly the way the visible audit keys the same button,
// or pressing it clears nothing. This is the run7 key, character for character.
test('a pressed pill produces the key the visible audit reported', () => {
  const control = {
    businessLabel: null,
    text: '确认预约',
    capability: 'transition',
    viewId: 'booking-detail',
  };
  assert.deepEqual(businessActionTargetsFromControl(control), ['booking-detail:transition:确认预约']);
  assert.equal(
    businessActionTargetKey({ viewId: 'booking-detail', capability: 'transition', label: '取消预约' }),
    'booking-detail:transition:取消预约',
  );
});

// The selector has to match what the templates write. `lifecycle-stepper.tsx` marks its
// buttons `data-business-action="transition"` + `data-transition-to`, and both detail
// surfaces wrap the stepper in `[data-record-detail]`.
test('the detail selector matches the markers the templates write', async () => {
  const stepper = await readFile(
    new URL('../packages/forge/templates/web-db-user/client/src/components/structures/lifecycle-stepper.tsx', import.meta.url),
    'utf8',
  );
  assert.match(stepper, /data-business-action="transition"/u);
  assert.match(stepper, /data-transition-to=/u);
  assert.match(stepper, /data-lifecycle-state=/u);
  assert.match(stepper, /data-lifecycle-status=/u);
  for (const detail of ['entity-detail-view.tsx', 'record-detail-dialog.tsx']) {
    const source = await readFile(
      new URL(`../packages/nocode/template-fragment/structures/${detail}`, import.meta.url),
      'utf8',
    );
    assert.match(source, /data-record-detail=/u, `${detail} must mark its detail surface`);
    assert.match(source, /LifecycleStepper/u, `${detail} must draw the stepper`);
  }
  assert.match(DETAIL_TRANSITION_CONTROL_SELECTOR, /\[data-record-detail\]/u);
  assert.match(DETAIL_TRANSITION_CONTROL_SELECTOR, /data-business-action="transition"/u);
  assert.match(ENABLED_DETAIL_TRANSITION_CONTROL_SELECTOR,
    /data-business-action="transition"\]:not\(:disabled\)/u,
    'disabled filtering applies to the transition button itself');
  assert.match(ENABLED_DETAIL_TRANSITION_CONTROL_SELECTOR,
    /data-transition-to\]:not\(:disabled\)/u,
    'both marker alternatives filter their own matched element');
});

test('the transition exercise does not search for a non-disabled descendant of a button', async () => {
  const source = await readFile(
    new URL('../packages/shared/scripts/browser-qa-collector.mjs', import.meta.url),
    'utf8',
  );
  const probe = source.slice(
    source.indexOf('async function inspectStateTransitionControls('),
    source.indexOf('const stateSelector', source.indexOf('async function inspectStateTransitionControls(')),
  );
  assert.match(probe, /surface\.locator\(ENABLED_DETAIL_TRANSITION_CONTROL_SELECTOR\)/u);
  assert.doesNotMatch(probe, /locator\(DETAIL_TRANSITION_CONTROL_SELECTOR\)[\s\S]*?\.locator\(':not\(:disabled\)'\)/u);
});

// The receipt path is not a second definition of "verified": it has to reach the same
// list the mutation audit fills, or the diff at the end of the viewport still blocks.
test('navigation-side receipts reach the viewport verified list', async () => {
  const source = await readFile(
    new URL('../packages/shared/scripts/browser-qa-collector.mjs', import.meta.url),
    'utf8',
  );
  // The audit returns them...
  assert.match(source, /businessActionSources,\n {4}verifiedBusinessActionLabels,\n {4}verifiedBusinessActionTargets,/u);
  // ...and the viewport folds them in beside the mutation audit's, not instead of them.
  assert.match(
    source,
    /const verifiedBusinessActionTargets = \[\n\s*\.\.\.\(navigationAudit\.verifiedBusinessActionTargets \?\? \[\]\),\n\s*\.\.\.mutationAudit\.verifiedBusinessActionTargets,/u,
  );
  assert.match(
    source,
    /const verifiedBusinessActionLabels = \[\n\s*\.\.\.\(navigationAudit\.verifiedBusinessActionLabels \?\? \[\]\),\n\s*\.\.\.mutationAudit\.verifiedBusinessActionLabels,/u,
  );
  // A receipt is only ever recorded on the branch where the state actually moved. The
  // three failure returns of the detail probe carry `null` in the receipt position.
  const probe = source.slice(
    source.indexOf('async function exerciseDetailTransition('),
    source.indexOf('function stateTransitionResult('),
  );
  const returns = [...probe.matchAll(/return \[\[([^\]]*)\], (null|\{)/gu)]
    .map(([, failure, receipt]) => ({ failure: failure.trim(), receipt }));
  const receipted = returns.filter(entry => entry.receipt === '{');
  const receiptFree = returns.filter(entry => entry.receipt === 'null');
  // Exactly one branch may hand back a receipt, and it is the one that returns no
  // failure -- the state moved and, where the provider persists, survived the reload.
  assert.equal(receipted.length, 1, 'exactly one branch of the detail probe may record a receipt');
  assert.equal(receipted[0].failure, '', 'a receipt may only ride a failure-free return');
  assert.equal(receiptFree.length, 3, 'the three failure returns must stay receipt-free');
  for (const entry of receiptFree) {
    assert.notEqual(entry.failure, '', 'a receipt-free return must name a failure');
  }
});

test('every simultaneously visible detail transition gets its own record receipt', async () => {
  const source = await readFile(
    new URL('../packages/shared/scripts/browser-qa-collector.mjs', import.meta.url),
    'utf8',
  );
  const audit = source.slice(
    source.indexOf("if (surfaceKind === 'detail')"),
    source.indexOf('const stateSelector', source.indexOf("if (surfaceKind === 'detail')")),
  );
  assert.match(audit, /for \(const targetTo of targets\.length/u);
  assert.match(audit, /usedRecordIds\.add\(receipt\.recordId\)/u,
    'mutually exclusive transitions must not be claimed from one record');
  assert.match(audit, /verifiedTargets\.push\(\.\.\.receipt\.targets\)/u);
});
