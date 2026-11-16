import assert from 'node:assert/strict';
import test from 'node:test';
import {
  browserQaProblemRepairs,
  compactWorkflowCommandResult,
} from '../packages/shared/scripts/manus-app-workflow.mjs';

// A recorded production failure: complete-release returned four audit codes and no
// statement of the DOM contract behind any of them, so the repair turn had to guess
// which attribute the collector reads.
const PRODUCTION_PROBLEMS = [
  'desktop.identityFailures: missing-active-role-projection:admin,content_manager',
  'desktop.unverifiedBusinessActionTargets: digital-memorial-operations-dashboard:新增逝者02',
  'mobile.identityFailures: missing-active-role-projection:admin,content_manager',
  'mobile.unverifiedBusinessActionTargets: digital-memorial-operations-dashboard:新增逝者02',
];

test('audit codes are decoded into the contract each one checks', () => {
  const repairs = browserQaProblemRepairs(PRODUCTION_PROBLEMS);

  assert.deepEqual(
    repairs.map(repair => repair.code),
    ['missing-active-role-projection', 'unverifiedBusinessActionTargets'],
  );
  assert.match(repairs[0].repair, /data-active-role/u);
  assert.match(repairs[1].repair, /data-business-action-label/u);
  assert.match(repairs[1].repair, /data-business-capability/u);
});

// Both viewports report the same code; repeating its repair twice would spend the
// bounded envelope on duplicates.
test('a code repeated across viewports is explained once', () => {
  assert.equal(browserQaProblemRepairs(PRODUCTION_PROBLEMS).length, 2);
});

test('unrelated problems add no advice', () => {
  assert.deepEqual(browserQaProblemRepairs(['desktop.consoleErrors: Failed to load resource']), []);
  assert.deepEqual(browserQaProblemRepairs([]), []);
  assert.deepEqual(browserQaProblemRepairs(undefined), []);
});

test('role switcher codes each name their own repair', () => {
  const codes = browserQaProblemRepairs([
    'desktop.identityFailures: missing-role-switcher:admin,editor',
    'desktop.identityFailures: role-switcher-not-usable:admin,editor',
    'desktop.identityFailures: role-switcher-missing-options:editor',
    'mobile.identityFailures: authenticated-session-exposes-sign-in-action',
  ]).map(repair => repair.code);

  assert.deepEqual(codes, [
    'missing-role-switcher',
    'role-switcher-not-usable',
    'role-switcher-missing-options',
    'authenticated-session-exposes-sign-in-action',
  ]);
});

// The keep-list twice shipped a failure with its cause stripped; the decoded repairs
// must survive the same compaction as the problems they explain.
test('complete-release compaction keeps the repairs beside the problems', () => {
  const printed = compactWorkflowCommandResult('complete-release', {
    status: 'failed',
    problems: PRODUCTION_PROBLEMS,
    problemRepairs: browserQaProblemRepairs(PRODUCTION_PROBLEMS),
    observationPath: '/app/.manus/browser-observation.json',
    retryCommand: 'node workflow.mjs complete-release /app',
    instruction: 'Repair only the listed problems',
  });

  assert.equal(printed.problems.length, 4);
  assert.equal(printed.problemRepairs.length, 2);
  assert.match(printed.problemRepairs[0].repair, /data-active-role/u);
});

test('collect-browser-qa compaction keeps them too', () => {
  const printed = compactWorkflowCommandResult('collect-browser-qa', {
    status: 'failed',
    observationStatus: 'failed',
    problems: PRODUCTION_PROBLEMS,
    problemRepairs: browserQaProblemRepairs(PRODUCTION_PROBLEMS),
    retryCommand: 'node workflow.mjs complete-release /app',
    instruction: 'Fix only the listed product or plan problems',
  });

  assert.equal(printed.problemRepairs.length, 2);
});

// A role-projection timeout aborts the whole collection, so the model gets one line
// and no audit: the line has to carry the entire contract, including the runtime half
// (a switcher wired to local state can never move the actor's role).
test('a collector crash on role projection still names its repair', () => {
  const repairs = browserQaProblemRepairs([
    'BROWSER_QA_COLLECTOR_FAILED: role projection did not apply within 3000ms: admin',
  ]);

  assert.equal(repairs.length, 1);
  assert.equal(repairs[0].code, 'role-projection-did-not-apply');
  assert.match(repairs[0].repair, /manus-test-persona/u);
  assert.match(repairs[0].repair, /invalidate the actor query/u);
  assert.match(repairs[0].repair, /data-active-role/u);
});

// The instruction used to promise problemRepairs unconditionally, including on the
// failures that carry none.
test('the instruction only points at repairs that are present', async () => {
  const { compactWorkflowCommandResult: compact } = await import(
    '../packages/shared/scripts/manus-app-workflow.mjs'
  );
  const withRepairs = compact('complete-release', {
    status: 'failed',
    problems: ['desktop.identityFailures: missing-active-role-projection:admin'],
    problemRepairs: browserQaProblemRepairs([
      'desktop.identityFailures: missing-active-role-projection:admin',
    ]),
    instruction: 'Repair only the listed problems — problemRepairs names the DOM contract',
  });
  assert.equal(withRepairs.problemRepairs.length, 1);

  const withoutRepairs = compact('complete-release', {
    status: 'failed',
    problems: ['PREVIEW_SERVER_EXITED: code 1'],
    instruction: 'Repair only the listed problems then execute retryCommand exactly once',
  });
  assert.equal(withoutRepairs.problemRepairs, undefined);
  assert.doesNotMatch(withoutRepairs.instruction, /problemRepairs/u);
});

// Recorded run: one missing import produced 12 problems, and the repairs explained
// the identity contract — which was not broken — instead of the crash.
const CRASHED_RUN = [
  'desktop.consoleErrors: %o\n\n%s\n\n%s\n ReferenceError: useState is not defined',
  'desktop.identityFailures: missing-active-role-projection:visitor,admin',
  'desktop.identityFailures: missing-role-switcher:visitor,admin',
  'desktop.identityFailures: role-switcher-not-usable:visitor,admin',
  "desktop.routeStateFailures: audit:contract-navigation:locator.getAttribute: Timeout 5000ms exceeded.\nCall log:\n  - waiting for locator('[data-active-role]').first()",
  'mobile.consoleErrors: %o\n\n%s\n\n%s\n ReferenceError: useState is not defined',
  'mobile.identityFailures: missing-active-role-projection:visitor,admin',
];

test('a client crash is named as the cause and the symptoms are not repaired separately', () => {
  const repairs = browserQaProblemRepairs(CRASHED_RUN);

  assert.deepEqual(repairs.map(repair => repair.code), ['client-crash']);
  assert.match(repairs[0].repair, /consequence/u);
  assert.match(repairs[0].repair, /Fix the thrown error first/u);
});

test('identity findings without a crash keep their own repairs', () => {
  const repairs = browserQaProblemRepairs([
    'desktop.identityFailures: missing-active-role-projection:visitor,admin',
    'desktop.consoleErrors: Failed to load resource: net::ERR_NAME_NOT_RESOLVED',
  ]);

  assert.deepEqual(repairs.map(repair => repair.code), ['missing-active-role-projection']);
});
