import assert from 'node:assert/strict';
import test from 'node:test';
import { browserQaFailureSummary } from '../packages/shared/scripts/manus-app-workflow.mjs';

// A recorded run: five identical "Failed to load resource ... 500" lines per
// viewport filled half the twenty-problem budget while naming neither the request
// nor the reason, and the identity/route-state timeouts they caused were listed as
// peers rather than consequences.
const FIVE_HUNDREDS = Array.from(
  { length: 5 },
  () => 'Failed to load resource: the server responded with a status of 500 (Internal Server Error)',
);
const VIEWPORT = {
  serverErrors: ['500 /api/trpc/manusDomain.actor -- TRPCError: no such table: manus_records'],
  consoleErrors: FIVE_HUNDREDS,
  identityFailures: [
    'missing-active-role-projection:admin,content_manager',
    'missing-role-switcher:admin,content_manager',
    'role-switcher-not-usable:admin,content_manager',
  ],
  routeStateFailures: [
    'audit:contract-navigation:locator.getAttribute: Timeout 5000ms exceeded.',
    'audit:contract-mutations:locator.getAttribute: Timeout 5000ms exceeded.',
  ],
};

test('the failing request leads the report, ahead of what it caused', () => {
  const summary = browserQaFailureSummary({ desktop: VIEWPORT, mobile: VIEWPORT });

  assert.match(summary[0], /^desktop\.serverErrors: 500 \/api\/trpc\/manusDomain\.actor/u);
  assert.match(summary[0], /no such table/u);
  assert.ok(
    summary.findIndex(item => item.includes('identityFailures')) >
      summary.findIndex(item => item.includes('serverErrors')),
    'identity symptoms must not outrank the server error that caused them',
  );
});

test('identical console lines collapse instead of spending the budget', () => {
  const summary = browserQaFailureSummary({ desktop: VIEWPORT, mobile: VIEWPORT });
  const consoleLines = summary.filter(item => item.includes('.consoleErrors:'));

  assert.equal(consoleLines.length, 2, 'one per viewport, not five');
  // Everything real still fits: previously the duplicates crowded categories out.
  for (const category of ['serverErrors', 'identityFailures', 'routeStateFailures']) {
    assert.ok(
      summary.some(item => item.includes(`desktop.${category}`)),
      `desktop.${category} must survive the twenty-problem budget`,
    );
    assert.ok(
      summary.some(item => item.includes(`mobile.${category}`)),
      `mobile.${category} must survive the twenty-problem budget`,
    );
  }
});

test('distinct problems in one category are still all reported', () => {
  const summary = browserQaFailureSummary({
    desktop: { identityFailures: ['a', 'b', 'c'] },
    mobile: {},
  });

  assert.deepEqual(summary, [
    'desktop.identityFailures: a',
    'desktop.identityFailures: b',
    'desktop.identityFailures: c',
  ]);
});
