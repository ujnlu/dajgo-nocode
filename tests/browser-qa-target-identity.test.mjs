import assert from 'node:assert/strict';
import { readFile } from 'node:fs/promises';
import test from 'node:test';
import { duplicateRoleProjectionFailures, targetIdentity } from '../packages/shared/scripts/browser-qa-collector.mjs';
import { incrementalBrowserQaDecision } from '../packages/shared/scripts/browser-qa-incremental.mjs';

const collectorSource = await readFile(
  new URL('../packages/shared/scripts/browser-qa-collector.mjs', import.meta.url),
  'utf8',
);

// The port is not a property of the app. `startPreview` shifts to the next free port
// whenever the one it asked for is busy, which on a run building two products is most
// rounds — and the whole URL was the key, so every shift read as a different target and
// invalidated the incremental ledger.
//
// Measured on an 86-minute two-app run: the preview alternated 4310 / 4311 / 4325 and
// every one of the 23 browser passes collected in full, one of them for 118 seconds.
// Incremental collection had never engaged in a recorded run.
test('a shifted preview port is the same target', () => {
  assert.equal(
    targetIdentity('http://127.0.0.1:4311/'),
    targetIdentity('http://127.0.0.1:4325/'),
  );
  assert.equal(targetIdentity('http://127.0.0.1:4311'), targetIdentity('http://127.0.0.1:4311/'));
});

// What the port was standing in for is done by checks that actually do it. A different
// host or a different path is still a different target.
test('a different host or path is still a different target', () => {
  assert.notEqual(targetIdentity('http://127.0.0.1:4311/'), targetIdentity('http://localhost:4311/'));
  assert.notEqual(targetIdentity('http://127.0.0.1:4311/'), targetIdentity('http://127.0.0.1:4311/preview'));
  assert.notEqual(targetIdentity('http://127.0.0.1:4311/'), targetIdentity('https://127.0.0.1:4311/'));
  // Unparseable input is carried through rather than collapsed to one bucket.
  assert.equal(targetIdentity('not a url'), 'not a url');
  assert.equal(targetIdentity(undefined), '');
});

// And the decision it feeds now survives a round on a different port.
test('the incremental decision survives a port shift', () => {
  const clean = {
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
    formProjectionFailures: ['reserve:missing create entry'],
    pageHierarchyFailures: [],
    periodFailures: [],
    unnamedInteractiveControls: [],
    undersizedTouchTargets: [],
    visibleInertControls: [],
    unverifiedBusinessActionLabels: [],
    unverifiedBusinessActionTargets: [],
    routeStateFailures: [],
    primaryTaskFlows: [],
    verifiedNavigationViewIds: [],
    verifiedRoutePathsByView: {},
    verifiedBusinessActionLabels: [],
    verifiedBusinessActionTargets: [],
    images: [],
  };
  const knownViewIds = ['reserve', 'menu', 'mine', 'hub'];
  const ownership = {
    sharedDigest: 'shared-1',
    familyDigests: { reserve: 'r1', menu: 'm1', mine: 'n1', hub: 'h1' },
    viewsByFamily: { reserve: ['reserve'], menu: ['menu'], mine: ['mine'], hub: ['hub'] },
  };
  const decision = incrementalBrowserQaDecision({
    cachedObservation: { desktop: clean, mobile: clean },
    // Written on the round that ran at :4311.
    ledger: {
      policyVersion: 25,
      collectorDigest: 'c1',
      targetUrl: targetIdentity('http://127.0.0.1:4311/'),
      collectionPlanDigest: 'p1',
      sharedDigest: 'shared-1',
      familyDigests: { reserve: 'r0', menu: 'm1', mine: 'n1', hub: 'h1' },
    },
    currentOwnership: ownership,
    // This round got :4325.
    currentContext: {
      policyVersion: 25,
      collectorDigest: 'c1',
      targetUrl: targetIdentity('http://127.0.0.1:4325/'),
      collectionPlanDigest: 'p1',
    },
    knownViewIds,
  });
  assert.equal(decision.mode, 'affected-only', `widened instead: ${decision.reason}`);
  assert.deepEqual(decision.scopeViewIds, ['reserve']);
});

// Three counterexamples from one blocked run: a generated content studio whose
// `browser-observation.json` carried two `business-command-missing-contract-marker`
// entries, two `unverifiedBusinessActionLabels`, three `unverifiedBusinessActionTargets`
// and two `identityFailures` -- none of which named a defect in the product.
//
// The first two come from the same cause. `ContentTask` had rows titled `流程节点确认`
// and `客户回访确认`; `businessActionPattern` reads `确认` and turned both record names
// into phantom business commands. The third is the persona check: `admin` and `producer`
// were compared on `studio-home`, the one View where the contract grants them exactly
// the same three verbs, so "these two roles render the same" was true by construction.

function markedElement(attributes = {}) {
  return {
    hasAttribute: name => Object.hasOwn(attributes, name),
    matches: selector => selector
      .split(',')
      .map(part => part.trim().replace(/^\[|\]$/gu, ''))
      .some(name => Object.hasOwn(attributes, name)),
  };
}

// The shipped filter, not a copy of it: extracted from the collector's own source, since
// it runs inside `page.evaluate` and cannot be imported. Asserting the match is unique is
// half the point -- two similar chains and this measures whichever one came first.
function soleFilterPredicate(pattern, parameter) {
  const matches = [...collectorSource.matchAll(pattern)];
  assert.equal(matches.length, 1, `expected exactly one match for ${pattern}`);
  // eslint-disable-next-line no-new-func -- the predicate reads only hasAttribute and
  // matches off its argument, which the mock above provides.
  return new Function(`return (${parameter} => ${matches[0][1]});`)();
}

test('an undeclared record-detail control is a record name, not a business command', () => {
  const collected = soleFilterPredicate(
    /\.filter\(element => (element\.hasAttribute\('data-business-capability'\)[\s\S]*?\|\| !element\.matches\('\[data-record-detail-target\]'\))\)\n/gu,
    'element',
  );

  // The measured shape: `dashboard-view.tsx` renders the row opener as a button carrying
  // the record's primary field as its text and no capability marker at all.
  assert.equal(
    collected(markedElement({ 'data-record-detail-target': 'true', 'data-record-id': 'task-7' })),
    false,
    'a row opener is not a command',
  );
  // The gate is not loosened: a control that declares itself stays a command wherever it
  // sits, including on the same element as the marker.
  for (const declaration of ['data-business-capability', 'data-business-action', 'data-business-action-label']) {
    assert.equal(
      collected(markedElement({ 'data-record-detail-target': 'true', [declaration]: 'delete' })),
      true,
      `${declaration} outranks the marker`,
    );
  }
  // And a command that carries no marker at all is untouched by this filter.
  assert.equal(collected(markedElement({})), true, 'an ordinary command still collects');
});

// Both audits feed one `unverifiedBusinessActionTargets` list, so excluding the row
// opener in only one of them moves the phantom rather than removing it.
test('the navigation audit excludes the same control on the same terms', () => {
  const collected = soleFilterPredicate(
    /&& (\(item\.hasAttribute\('data-business-capability'\)[\s\S]*?\|\| !item\.matches\('\[data-record-detail-target\]'\)\))\n/gu,
    'item',
  );

  assert.equal(collected(markedElement({ 'data-record-detail-target': 'true' })), false);
  assert.equal(collected(markedElement({ 'data-record-detail-target': 'true', 'data-business-action': 'delete' })), true);
  assert.equal(collected(markedElement({})), true);
});

test('an explicit business-action marker outranks the record wrapper exclusion', () => {
  assert.match(collectorSource, /getAttribute\('data-business-action'\) === 'create'/u);
  assert.match(collectorSource, /getAttribute\('data-business-action'\) === 'update'/u);
});

// The persona check, decided on the surface it was actually measured on.
//
// `roleProjectionViewId` picks the first View that excludes anybody, which sent both
// `admin` and `producer` to `studio-home`. The two roles do differ elsewhere, so
// `contract-defects.mjs`'s whole-product `duplicateRoleProjections` never filed the pair
// and `repair.mjs`'s exact-string exclusion set never matched it -- the finding returned
// every round as a blocker nothing could file.
test('two roles compared where the contract grants them the same verbs are not a finding', () => {
  const pair = new Map([['projection-string', ['admin', 'producer']]]);
  // Real grants from the blocked run's `contract.ts`.
  const mutationViews = [
    {
      viewId: 'studio-home',
      create: true,
      createRoles: ['producer', 'admin'],
      update: true,
      updateRoles: ['producer', 'editor', 'admin'],
      deleteRoles: ['producer', 'admin'],
    },
    {
      viewId: 'creator-wall',
      create: false,
      createRoles: [],
      update: true,
      updateRoles: ['producer', 'admin'],
      // The only verb that tells the two apart here, which is why `deleteRoles` is
      // collected unconditionally rather than behind a `view.delete` flag.
      deleteRoles: ['admin'],
    },
  ];
  const failures = viewId => duplicateRoleProjectionFailures({
    rolesByProjection: pair,
    strict: true,
    mutationViews,
    projectionViewByRole: new Map([['admin', viewId], ['producer', viewId]]),
  });

  assert.deepEqual(failures('studio-home'), [], 'identical grants, identical render, no defect');
  const expected = ['role-product-projection-did-not-change', 'role-product-projection-did-not-change:admin,producer'];
  assert.deepEqual(failures('creator-wall'), expected, 'a delete-only difference still has to show');
  // Absence of evidence reports exactly as before: an unknown View, and a caller that
  // passes none of this at all. Silence on missing input is how a check stops being one.
  assert.deepEqual(failures('unknown-view'), expected);
  assert.deepEqual(duplicateRoleProjectionFailures({ rolesByProjection: pair, strict: true }), expected);
});
