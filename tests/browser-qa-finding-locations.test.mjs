import assert from 'node:assert/strict';
import test from 'node:test';
import {
  MOBILE_PENDING_STATUS,
  browserObservationProblems,
} from '../packages/shared/scripts/browser-qa-evidence.mjs';
import { auditErrorSummary } from '../packages/shared/scripts/browser-qa-collector.mjs';

// A finding that names a control and no file is a search task. The preview already
// carries the answer: `jsxLocPlugin` stamps `data-loc="path:line:col"` on every authored
// element (templates/*/vite.config.ts), and nothing read it. Measured cost of not
// reading it, on one session: 96 reads of browser-qa-collector.mjs, 258KB, working out
// how a key like `restaurant-hub:update:编辑` is assembled.

const EMPTY_FIELDS = {
  hiddenCriticalControls: [],
  visibleInertControls: [],
  searchBindingFailures: [],
  duplicateSemanticSections: [],
  chartFailures: [],
  controlLayoutFailures: [],
  disclosureFailures: [],
  formProjectionFailures: [],
  identityFailures: [],
  inertActionFailures: [],
  mapFailures: [],
  pageHierarchyFailures: [],
  periodFailures: [],
  unnamedInteractiveControls: [],
  undersizedTouchTargets: [],
  unverifiedBusinessActionLabels: [],
  unverifiedBusinessActionTargets: [],
  routeStateFailures: [],
};

function observation(desktop) {
  return {
    schemaVersion: 2,
    operationMode: 'create',
    desktop: {
      completed: true,
      consoleErrors: [],
      horizontalOverflow: false,
      ...EMPTY_FIELDS,
      primaryTaskFlows: [{
        id: 'nav-hub',
        status: 'passed',
        steps: ['open', 'inspect'],
        terminalKind: 'state',
        terminalResult: 'the hub renders its contract-bound records',
      }],
      verifiedBusinessActionLabels: [],
      ...desktop,
    },
    mobile: { scopeStatus: MOBILE_PENDING_STATUS, completed: false, consoleErrors: [], images: [] },
  };
}

test('an unverified business action names the line it was written on', () => {
  const problems = browserObservationProblems(observation({
    unverifiedBusinessActionTargets: ['restaurant-hub:update:编辑'],
    unverifiedBusinessActionLabels: ['开始制作'],
    businessActionSources: {
      'restaurant-hub:update:编辑': 'client/src/components/operations-pages.tsx:412:9',
      开始制作: 'client/src/components/operations-pages.tsx:588:13',
    },
  }));
  assert.ok(problems.some(problem => problem
    === 'desktop unverified route business action: restaurant-hub:update:编辑 @ client/src/components/operations-pages.tsx:412:9'));
  assert.ok(problems.some(problem => problem
    === 'desktop unverified business action: 开始制作 @ client/src/components/operations-pages.tsx:588:13'));
});

// The collector only records locations for the controls it is about to report, and a
// preview built without the JSX plugin has none at all. Both cases still report the
// finding -- the location is an addition, never a precondition.
test('a finding with no recorded location is still reported', () => {
  const problems = browserObservationProblems(observation({
    unverifiedBusinessActionTargets: ['restaurant-hub:update:编辑'],
  }));
  assert.ok(problems.includes('desktop unverified route business action: restaurant-hub:update:编辑'));
});

// `describe()` already appends its own location, so the lookup must not double it.
test('a finding that already carries a location is left alone', () => {
  const already = 'button:提交 @ client/src/pages/views/order-kanban.tsx:31:7';
  const problems = browserObservationProblems(observation({
    unnamedInteractiveControls: [already],
    businessActionSources: { [already]: 'client/src/elsewhere.tsx:1:1' },
  }));
  assert.ok(problems.includes(`desktop unnamed interactive control: ${already}`));
});

// A Playwright timeout's `Call log:` block is forty lines of selector retries, different
// on every run for the same defect. Pasted into a finding it buries the view id and
// makes the stall ledger read two identical rounds as two different ones.
test('an audit error is summarised to one stable line', () => {
  const error = new Error('locator.click: Timeout 5000ms exceeded.\nCall log:\n  - waiting for locator(...)');
  assert.equal(auditErrorSummary(error), 'locator.click: Timeout 5000ms exceeded.');
  assert.equal(auditErrorSummary('boom'), 'boom');
  assert.equal(auditErrorSummary(new Error('')), 'unknown error');
});

// `page.goto` against a navigation still in flight throws `interrupted by another
// navigation`, and that throw escapes as `BROWSER_QA_COLLECTOR_FAILED`: the whole round
// lost, and nothing said about the product. Draining and asking once more is the fix; a
// second failure is a real one.
test('an interrupted entry navigation is drained and retried once', async () => {
  const { gotoSettled } = await import('../packages/shared/scripts/browser-qa-collector.mjs');
  const calls = [];
  const racing = {
    goto: async url => {
      calls.push(`goto:${url}`);
      if (calls.filter(call => call.startsWith('goto')).length === 1) {
        throw new Error(`Navigation to "${url}" is interrupted by another navigation to "${url}"`);
      }
      return { status: () => 200 };
    },
    waitForLoadState: async state => { calls.push(`settle:${state}`); },
  };
  const response = await gotoSettled(racing, 'http://127.0.0.1:4311/');
  assert.equal(response.status(), 200);
  assert.deepEqual(calls, [
    'goto:http://127.0.0.1:4311/',
    'settle:domcontentloaded',
    'goto:http://127.0.0.1:4311/',
  ]);
});

test('any other navigation error is left to throw', async () => {
  const { gotoSettled } = await import('../packages/shared/scripts/browser-qa-collector.mjs');
  await assert.rejects(
    () => gotoSettled({ goto: async () => { throw new Error('net::ERR_CONNECTION_REFUSED'); } }, 'http://x/'),
    /ERR_CONNECTION_REFUSED/u,
  );
});

test('a second interruption is a real failure', async () => {
  const { gotoSettled } = await import('../packages/shared/scripts/browser-qa-collector.mjs');
  const always = {
    goto: async url => { throw new Error(`Navigation to "${url}" is interrupted by another navigation`); },
    waitForLoadState: async () => {},
  };
  await assert.rejects(() => gotoSettled(always, 'http://x/'), /interrupted by another navigation/u);
});
