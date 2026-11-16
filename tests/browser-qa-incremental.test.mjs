import assert from 'node:assert/strict';
import test from 'node:test';
import { mkdir, mkdtemp, writeFile } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import path from 'node:path';
import {
  attributeFailureViews,
  familyOwnership,
  cachedFailureScope,
  collectionPlanDigest,
  incrementalBrowserQaDecision,
  mergeViewportArtifacts,
  mergeViewportEvidence,
  sliceContractExpectations,
} from '../packages/shared/scripts/browser-qa-incremental.mjs';
import { MOBILE_PENDING_STATUS } from '../packages/shared/scripts/browser-qa-evidence.mjs';

// Incremental browser QA (SOURCES.md): recorded evidence is history; repairs
// rerun only failed and directly affected routes; the cache may only ever
// contribute passing evidence.

const KNOWN = ['expense-list', 'expense-list-archive', 'asset-board', 'budget-report'];

const CLEAN_VIEWPORT = {
  completed: true,
  consoleErrors: [],
  horizontalOverflow: false,
  hiddenCriticalControls: [],
  duplicateSemanticSections: [],
  chartFailures: [],
  controlLayoutFailures: [],
  inertActionFailures: [],
  searchBindingFailures: [],
  disclosureFailures: [],
  identityFailures: [],
  mapFailures: [],
  formProjectionFailures: [],
  pageHierarchyFailures: [],
  periodFailures: [],
  unnamedInteractiveControls: [],
  undersizedTouchTargets: [],
  visibleInertControls: [],
  unverifiedBusinessActionLabels: [],
  unverifiedBusinessActionTargets: [],
  routeStateFailures: [],
  primaryTaskFlows: [
    {
      id: 'nav-expense-list',
      viewId: 'expense-list',
      status: 'passed',
      steps: ['open', 'inspect'],
      terminalKind: 'state',
      terminalResult: 'the expense list renders its contract-bound records',
      businessActionLabel: '新建报销',
      businessActionTarget: 'expense-list:create:新建报销',
    },
    {
      id: 'nav-asset-board',
      viewId: 'asset-board',
      status: 'passed',
      steps: ['open', 'inspect'],
      terminalKind: 'state',
      terminalResult: 'the asset board renders its contract-bound records',
      businessActionLabel: '登记资产',
      businessActionTarget: 'asset-board:create:登记资产',
    },
  ],
  verifiedNavigationViewIds: ['expense-list', 'asset-board', 'budget-report'],
  verifiedRoutePathsByView: {
    'expense-list': '/expense-list',
    'asset-board': '/asset-board',
    'budget-report': '/budget-report',
  },
  verifiedBusinessActionLabels: ['新建报销', '登记资产'],
  verifiedBusinessActionTargets: ['expense-list:create:新建报销', 'asset-board:create:登记资产'],
  images: [],
};

test('attribution requires a clean token boundary', () => {
  assert.deepEqual([...attributeFailureViews('expense-list:missing mutation surface', KNOWN)], ['expense-list']);
  // expense-list appears inside expense-list-archive; only the longer id matches.
  assert.deepEqual([...attributeFailureViews('navigation:expense-list-archive', KNOWN)], ['expense-list-archive']);
  assert.equal(attributeFailureViews('some global failure', KNOWN).size, 0);
});

test('cached failures map to a scope; global defects are unattributable', () => {
  const failing = {
    ...CLEAN_VIEWPORT,
    formProjectionFailures: ['expense-list:missing mutation surface'],
  };
  assert.deepEqual([...cachedFailureScope(failing, KNOWN)], ['expense-list']);

  assert.equal(cachedFailureScope({ ...CLEAN_VIEWPORT, consoleErrors: ['boom'] }, KNOWN), null);
  assert.equal(cachedFailureScope({ ...CLEAN_VIEWPORT, horizontalOverflow: true }, KNOWN), null);
  assert.equal(
    cachedFailureScope({ ...CLEAN_VIEWPORT, routeStateFailures: ['unlabelled global defect'] }, KNOWN),
    null,
  );
});

function decisionInput(overrides = {}) {
  const ownership = {
    sharedDigest: 'shared-1',
    familyDigests: { 'family-expense': 'f1', 'family-asset': 'f2' },
    viewsByFamily: {
      'family-expense': ['expense-list', 'expense-list-archive'],
      'family-asset': ['asset-board', 'budget-report'],
    },
  };
  return {
    cachedObservation: {
      desktop: CLEAN_VIEWPORT,
      mobile: { ...CLEAN_VIEWPORT },
    },
    ledger: {
      policyVersion: 25,
      collectorDigest: 'c1',
      targetUrl: 'http://localhost:5173',
      collectionPlanDigest: 'p1',
      sharedDigest: 'shared-1',
      familyDigests: { 'family-expense': 'f1', 'family-asset': 'f2' },
    },
    currentOwnership: ownership,
    currentContext: {
      policyVersion: 25,
      collectorDigest: 'c1',
      targetUrl: 'http://localhost:5173',
      collectionPlanDigest: 'p1',
    },
    knownViewIds: KNOWN,
    ...overrides,
  };
}

test('a family-local change reruns only that family plus recorded failures', () => {
  const input = decisionInput();
  input.currentOwnership = {
    ...input.currentOwnership,
    familyDigests: { 'family-expense': 'f1-changed', 'family-asset': 'f2' },
  };
  const decision = incrementalBrowserQaDecision(input);
  assert.equal(decision.mode, 'affected-only');
  assert.deepEqual(decision.scopeViewIds, ['expense-list', 'expense-list-archive']);
});

test('shared-authority changes and unattributable failures widen to full', () => {
  const shared = decisionInput();
  shared.currentOwnership = { ...shared.currentOwnership, sharedDigest: 'shared-2' };
  assert.equal(incrementalBrowserQaDecision(shared).mode, 'full');

  const unattributable = decisionInput();
  unattributable.currentOwnership = {
    ...unattributable.currentOwnership,
    familyDigests: { 'family-expense': 'f1-changed', 'family-asset': 'f2' },
  };
  unattributable.cachedObservation = {
    desktop: { ...CLEAN_VIEWPORT, consoleErrors: ['boom'] },
    mobile: { ...CLEAN_VIEWPORT },
  };
  assert.equal(incrementalBrowserQaDecision(unattributable).mode, 'full');

  const everything = decisionInput();
  everything.currentOwnership = {
    ...everything.currentOwnership,
    familyDigests: { 'family-expense': 'x', 'family-asset': 'y' },
  };
  assert.equal(incrementalBrowserQaDecision(everything).mode, 'full');
});

test('post-collection plan authoring does not change the collection digest', () => {
  const plan = { operationMode: 'create', desktop: { primaryTaskFlows: [] }, mobile: { primaryTaskFlows: [] } };
  const before = collectionPlanDigest(plan);
  const after = collectionPlanDigest({
    ...plan,
    score: 93,
    visualReview: { status: 'passed' },
    qualityGates: { 'visual-execution': { status: 'passed' } },
  });
  assert.equal(before, after);
  assert.notEqual(before, collectionPlanDigest({ ...plan, operationMode: 'redesign' }));
});

test('sliced expectations keep the full inventories for global checks', () => {
  const expectations = {
    navigation: KNOWN.map(viewId => ({ viewId })),
    mutationViews: [{ viewId: 'expense-list' }, { viewId: 'asset-board' }],
    temporalViews: [],
    geographicMapViewIds: [],
    navigationByRole: { admin: KNOWN },
    roles: ['admin', 'clerk'],
  };
  const sliced = sliceContractExpectations(expectations, ['expense-list']);
  assert.deepEqual(sliced.navigation.map(item => item.viewId), ['expense-list']);
  assert.deepEqual(sliced.mutationViews.map(item => item.viewId), ['expense-list']);
  assert.deepEqual(sliced.navigationExpectedViewIds, KNOWN);
  assert.equal(sliced.navigationTotal, 4);
  assert.deepEqual(sliced.navigationByRole, expectations.navigationByRole);
  assert.deepEqual(sliced.roles, expectations.roles);
});

test('merge keeps unscoped history and never over-claims for scoped views', () => {
  const fresh = {
    ...CLEAN_VIEWPORT,
    primaryTaskFlows: [
      {
        id: 'nav-expense-list',
        viewId: 'expense-list',
        status: 'passed',
        steps: ['open', 'inspect'],
        terminalKind: 'state',
        terminalResult: 'the repaired expense list renders its contract-bound records',
        businessActionLabel: '新建报销',
        businessActionTarget: 'expense-list:create:新建报销',
      },
    ],
    verifiedNavigationViewIds: ['expense-list'],
    verifiedRoutePathsByView: { 'expense-list': '/expense-list' },
    verifiedBusinessActionLabels: ['新建报销'],
    verifiedBusinessActionTargets: ['expense-list:create:新建报销'],
  };
  const merged = mergeViewportEvidence({
    cached: CLEAN_VIEWPORT,
    fresh,
    scopeViewIds: ['expense-list'],
    knownViewIds: KNOWN,
  });
  assert.deepEqual(
    [...merged.verifiedNavigationViewIds].sort(),
    ['asset-board', 'budget-report', 'expense-list'],
  );
  assert.equal(merged.verifiedRoutePathsByView['asset-board'], '/asset-board');
  assert.deepEqual([...merged.verifiedBusinessActionLabels].sort(), ['新建报销', '登记资产']);
  assert.deepEqual(merged.primaryTaskFlows.map(flow => flow.id).sort(), ['nav-asset-board', 'nav-expense-list']);
  assert.match(
    merged.primaryTaskFlows.find(flow => flow.id === 'nav-expense-list').terminalResult,
    /repaired/u,
  );

  // Over-claim protection: a scoped view's cached verification never
  // survives on its own — only fresh evidence can vouch for scoped views.
  const silentBreak = mergeViewportEvidence({
    cached: CLEAN_VIEWPORT,
    fresh: { ...fresh, primaryTaskFlows: [], verifiedBusinessActionTargets: [], verifiedBusinessActionLabels: [] },
    scopeViewIds: ['expense-list'],
    knownViewIds: KNOWN,
  });
  assert.ok(!silentBreak.verifiedBusinessActionTargets.includes('expense-list:create:新建报销'));
  assert.ok(!silentBreak.verifiedBusinessActionLabels.includes('新建报销'));
});

test('artifact merge prefers fresh files and keeps unscoped history', () => {
  const merged = mergeViewportArtifacts(
    [
      { path: '.manus/browser-qa-evidence/desktop.png', sha256: 'old' },
      { path: '.manus/browser-qa-evidence/desktop-old-flow.png', sha256: 'keep' },
    ],
    [{ path: '.manus/browser-qa-evidence/desktop.png', sha256: 'new' }],
  );
  assert.deepEqual(merged, [
    { path: '.manus/browser-qa-evidence/desktop-old-flow.png', sha256: 'keep' },
    { path: '.manus/browser-qa-evidence/desktop.png', sha256: 'new' },
  ]);
});

// An app with no page families still has owners: forge writes one authored module per
// View at `client/src/pages/views/<viewId>.tsx`, which is the family relation one view
// wide. `familyOwnership` returned null for that layout, so the decision below answered
// `no-recorded-evidence` every time and every repair round of every forge run paid a
// full ~60s browser pass to re-audit routes nobody had touched.
test('an app with one module per view is incremental too', async () => {
  const root = await mkdtemp(path.join(tmpdir(), 'per-view-ownership-'));
  await mkdir(path.join(root, 'client/src/pages/views'), { recursive: true });
  await writeFile(path.join(root, 'client/src/App.tsx'), 'export default function App() { return null; }\n');
  const page = (view, body) => writeFile(
    path.join(root, `client/src/pages/views/${view}.tsx`),
    `export default function View() { return <p>${body}</p>; }\n`,
  );
  for (const view of ['expense-list', 'asset-board', 'budget-report']) await page(view, view);

  // The contract's View list, not the directory listing: that directory also holds
  // whatever the author factored out of the pages, and a helper keyed as a family owns
  // a route that does not exist. See tests/per-view-ownership.test.mjs.
  const knownViewIds = ['expense-list', 'asset-board', 'budget-report'];
  const before = await familyOwnership(root, knownViewIds);
  assert.deepEqual(Object.keys(before.familyDigests).sort(), ['asset-board', 'budget-report', 'expense-list']);
  assert.deepEqual(before.viewsByFamily['asset-board'], ['asset-board']);

  const context = { policyVersion: 'p', collectorDigest: 'c', targetUrl: 'u', collectionPlanDigest: 'd' };
  const ledger = { ...context, sharedDigest: before.sharedDigest, familyDigests: before.familyDigests };
  const cachedObservation = { desktop: { routeStateFailures: ['asset-board did not render declared field status'] }, mobile: {} };

  // One page edited: rerun that route, keep the recorded evidence for the other two.
  await page('asset-board', 'repaired');
  assert.deepEqual(
    incrementalBrowserQaDecision({ cachedObservation, ledger, currentOwnership: await familyOwnership(root, knownViewIds), currentContext: context, knownViewIds }),
    { mode: 'affected-only', scopeViewIds: ['asset-board'] },
  );

  // The shell is shared authority, and editing it still widens to everything.
  await writeFile(path.join(root, 'client/src/App.tsx'), 'export default function App() { return <div />; }\n');
  assert.equal(
    incrementalBrowserQaDecision({ cachedObservation, ledger, currentOwnership: await familyOwnership(root, knownViewIds), currentContext: context, knownViewIds }).reason,
    'shared-authority-changed',
  );
});

// A round whose desktop failed skips mobile by design, and a skipped viewport carries
// no evidence. Reading that as "widen the run" meant incremental collection could never
// engage inside a repair loop -- the one window it was built for. Measured on a
// two-app run: 38 browser passes, 100 minutes of them with desktop red, and
// `collection.mode` was `full` on every one.
test('a pending mobile costs mobile a full pass, not the whole run', () => {
  const input = decisionInput();
  input.currentOwnership = {
    ...input.currentOwnership,
    familyDigests: { 'family-expense': 'f1-changed', 'family-asset': 'f2' },
  };
  input.cachedObservation = {
    desktop: { ...CLEAN_VIEWPORT, formProjectionFailures: ['expense-list:missing update form'] },
    mobile: { scopeStatus: MOBILE_PENDING_STATUS, completed: false, consoleErrors: [], images: [] },
  };
  const decision = incrementalBrowserQaDecision(input);
  assert.equal(decision.mode, 'affected-only');
  assert.deepEqual(decision.scopeViewIds, ['expense-list', 'expense-list-archive']);
  // Mobile audited nothing, so it may reuse nothing: it is held to the whole contract
  // on the round it finally runs, which is the round desktop comes back clean.
  assert.deepEqual(decision.fullViewports, ['mobile']);
});

// The safety invariant is per viewport, not per run: desktop is the one every round
// collects, so without a reusable desktop cache there is nothing to be incremental
// about and the whole run widens exactly as it did before.
test('an unattributable desktop still widens the whole run', () => {
  const input = decisionInput();
  input.currentOwnership = {
    ...input.currentOwnership,
    familyDigests: { 'family-expense': 'f1-changed', 'family-asset': 'f2' },
  };
  input.cachedObservation = {
    desktop: { ...CLEAN_VIEWPORT, routeStateFailures: ['unlabelled global defect'] },
    mobile: { ...CLEAN_VIEWPORT },
  };
  const decision = incrementalBrowserQaDecision(input);
  assert.equal(decision.mode, 'full');
  assert.equal(decision.reason, 'desktop-failures-unattributable');
});

// A clean cache on both viewports keeps the old answer: nothing is listed as needing a
// full pass, so nothing in the collector changes behaviour for the ordinary case.
test('two attributable viewports name no full-pass viewport', () => {
  const input = decisionInput();
  input.currentOwnership = {
    ...input.currentOwnership,
    familyDigests: { 'family-expense': 'f1-changed', 'family-asset': 'f2' },
  };
  const decision = incrementalBrowserQaDecision(input);
  assert.equal(decision.mode, 'affected-only');
  assert.equal(decision.fullViewports, undefined);
});
