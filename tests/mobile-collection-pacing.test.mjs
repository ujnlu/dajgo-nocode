// Mobile costs half of every browser pass, and paying for it while desktop is still red
// buys nothing. Over one measured run, nine of eleven rounds had desktop failures, and
// rounds 2 through 6 re-reported the same six mobile problems unchanged while the run
// chased a desktop one.
//
// Mobile is not low-value — it found 8 things desktop never did — so this defers it
// rather than dropping it. The tests here are about the property that makes the deferral
// safe rather than merely cheap: a green verdict can never be reached without it.

import assert from 'node:assert/strict';
import { readFile } from 'node:fs/promises';
import test from 'node:test';

import {
  MOBILE_PENDING_STATUS,
  mobileCollectionPending,
} from '../packages/shared/scripts/browser-qa-evidence.mjs';
import { browserObservationProblems } from '../packages/shared/scripts/browser-qa-evidence.mjs';
import { cachedFailureScope } from '../packages/shared/scripts/browser-qa-incremental.mjs';
import { browserFindings } from '../packages/forge/scripts/stages.mjs';

test('a pending mobile is not a deferred one', async () => {
  const evidence = await readFile(
    new URL('../packages/shared/scripts/browser-qa-evidence.mjs', import.meta.url),
    'utf8',
  );
  // `user-deferred` means a person decided this product needs no mobile audit, and
  // `viewportDeferred` excludes such a viewport from the release verdict. Reusing it for
  // a round the collector skipped for speed would write a decision nobody made into the
  // receipt and let a green verdict be issued over a viewport nothing looked at.
  assert.notEqual(MOBILE_PENDING_STATUS, 'user-deferred');
  const { viewportDeferred } = await import('../packages/shared/scripts/browser-qa-evidence.mjs');
  assert.equal(viewportDeferred({ mobile: { scopeStatus: MOBILE_PENDING_STATUS, scopeReason: 'x'.repeat(20) } }, 'mobile'), false);
  assert.ok(mobileCollectionPending({ mobile: { scopeStatus: MOBILE_PENDING_STATUS } }));
  assert.ok(!mobileCollectionPending({ mobile: { scopeStatus: 'user-deferred' } }));
  // And it does not trip the malformed-deferral check on every failing round.
  assert.match(evidence, /scopeStatus === MOBILE_PENDING_STATUS\) continue;/u);
});

test('mobile is skipped only when desktop already failed, and only on a full round', async () => {
  const collector = await readFile(
    new URL('../packages/shared/scripts/browser-qa-collector.mjs', import.meta.url),
    'utf8',
  );
  // The condition is the whole safety property: the skip happens exactly on rounds the
  // run has to repeat anyway, so the round that passes is the round that paid for both.
  assert.match(collector, /const mobilePending = !mobileDeferred/u);
  assert.match(collector, /&& desktopFailed;/u);
  // And only on a full round. Deferral was priced against a mobile pass that was always
  // full -- half the round. An incremental round reruns a handful of routes, so mobile
  // costs that same handful, and paying it stops the run from meeting its touch-target
  // and drawer-navigation findings only after desktop has finally gone green.
  assert.match(collector, /\n      && !incremental\n/u);
  // Not a flag a caller can set to skip mobile on a passing round — the escape hatch
  // only turns the pacing off, never the viewport.
  assert.match(collector, /plan\.deferMobileUntilDesktopPasses !== false/u);
});

// Findings without coverage. They are real and are reported; the round is not
// releasable, and `MOBILE_PENDING_STATUS` is what says so to both readers of it -- the
// release check, and the next incremental decision, which must reuse none of it.
test('a partially collected mobile reports its findings and still blocks release', async () => {
  const { browserObservationProblems } = await import('../packages/shared/scripts/browser-qa-evidence.mjs');
  const clean = Object.fromEntries(BLOCKER_FIELDS.map(field => [field, []]));
  const problems = browserObservationProblems({
    schemaVersion: 2,
    operationMode: 'create',
    desktop: {
      ...clean,
      formProjectionFailures: ['expenses:missing create entry'],
      primaryTaskFlows: [{
        id: 'f', status: 'passed', steps: ['a', 'b'], terminalKind: 'state',
        terminalResult: 'the expense list renders its contract-bound records',
      }],
      verifiedBusinessActionLabels: [],
    },
    mobile: {
      ...clean,
      scopeStatus: MOBILE_PENDING_STATUS,
      scopeReason: 'collected over the 2 route(s) this round reran',
      undersizedTouchTargets: ['button:提交'],
      primaryTaskFlows: [{
        id: 'f', status: 'passed', steps: ['a', 'b'], terminalKind: 'state',
        terminalResult: 'the expense list renders its contract-bound records',
      }],
      verifiedBusinessActionLabels: [],
    },
  });
  assert.ok(problems.some(problem => problem.includes('mobile undersized touch target: button:提交')),
    'a mobile-only finding must not wait for desktop to go green');
  assert.ok(problems.some(problem => /mobile was collected over this round/u.test(problem)),
    'and the round must still be unreleasable');
  assert.equal(cachedFailureScope({ scopeStatus: MOBILE_PENDING_STATUS }, ['expenses']), null,
    'a partial viewport still contributes nothing to the next round');
});

test('an uncollected mobile is never cached as evidence', () => {
  // Empty set means "audited, nothing wrong". Nothing was audited, so the only safe
  // answer is null, which widens the next run to a full collection.
  assert.equal(cachedFailureScope({ scopeStatus: MOBILE_PENDING_STATUS }, ['expenses']), null);
  // A genuine user deferral still contributes an empty scope, as it always did.
  assert.deepEqual(cachedFailureScope({ scopeStatus: 'user-deferred' }, ['expenses']), new Set());
});

test('forge says which viewports a failing round actually covered', () => {
  // The status lives in the observation, not in the collector's stdout summary.
  const pending = browserFindings(
    JSON.stringify({
      status: 'failed',
      observationStatus: 'failed',
      problems: ['desktop.formProjectionFailures: expenses:missing create entry'],
    }),
    { observation: { mobile: { scopeStatus: MOBILE_PENDING_STATUS } } },
  );
  assert.match(pending.viewports, /desktop only/u);
  assert.match(pending.viewports, /always covers both/u);
  assert.match(pending.next, /forge repair/u);

  // A round that collected both says nothing about viewports — there is nothing to say.
  const complete = browserFindings(JSON.stringify({
    status: 'passed', observationStatus: 'passed', problems: [],
  }));
  assert.equal(complete.viewports, undefined);
});

const BLOCKER_FIELDS = [
  'hiddenCriticalControls', 'visibleInertControls', 'searchBindingFailures',
  'duplicateSemanticSections', 'chartFailures', 'controlLayoutFailures',
  'disclosureFailures', 'formProjectionFailures', 'identityFailures', 'mapFailures',
  'pageHierarchyFailures', 'periodFailures', 'routeStateFailures', 'inertActionFailures',
  'unnamedInteractiveControls', 'undersizedTouchTargets', 'consoleErrors', 'serverErrors',
];

test('an uncollected mobile blocks the receipt once, not once per check', () => {
  const observation = {
    schemaVersion: 2,
    operationMode: 'create',
    desktop: Object.fromEntries(BLOCKER_FIELDS.map(field => [field, []])),
    mobile: {
      scopeStatus: MOBILE_PENDING_STATUS,
      scopeReason: 'desktop failed on this round; mobile is collected once desktop is clean',
      completed: false,
      serverErrors: [], consoleErrors: [], horizontalOverflow: false, images: [],
    },
  };
  const problems = browserObservationProblems(observation);
  const mobileProblems = problems.filter(problem => problem.startsWith('mobile'));

  // It still blocks — half the run has not happened.
  assert.equal(mobileProblems.length, 1, `expected one line, got:\n${mobileProblems.join('\n')}`);
  assert.match(mobileProblems[0], /not collected on this round/u);
  assert.match(mobileProblems[0], /cannot be released/u);
  // And it does not enumerate every blocker field it is trivially missing.
  assert.equal(problems.filter(problem => /^mobile is missing/u.test(problem)).length, 0);
  // Nor is it mistaken for a malformed deferral.
  assert.equal(problems.filter(problem => /deferral requires scopeStatus/u.test(problem)).length, 0);
});
