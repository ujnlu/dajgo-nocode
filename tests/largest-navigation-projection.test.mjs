import assert from 'node:assert/strict';
import test from 'node:test';
import { largestNavigationProjection } from '../packages/shared/scripts/browser-qa-collector.mjs';

// A role-scoped product where no single role sees every leaf -- the normal shape for a
// multi-persona B2B app -- used to report the full leaf count as "authorized" anyway,
// because the reduce's initial accumulator was the fallback (total leaf count) rather
// than the bottom of the range, so no real role's count could ever beat it. Found on an
// 8-role, 59-view hotel operations app: the largest role saw 21 views, and the check
// still asserted 59 against `role: null`, which the caller never activates.
test('largest role projection is the true per-role max, not the unscoped total', () => {
  const navigationByRole = {
    'hotel-admin': Array.from({ length: 20 }, (_, i) => `view-${i}`),
    'reservation-agent': Array.from({ length: 21 }, (_, i) => `view-${i}`),
    'banquet-sales': Array.from({ length: 16 }, (_, i) => `view-${i}`),
  };
  const result = largestNavigationProjection(navigationByRole, 59);
  assert.equal(result.role, 'reservation-agent');
  assert.equal(result.count, 21);
});

// No role scoping at all -- navigationByRole is empty -- is exactly the case the
// fallback exists for: everyone sees every leaf, so the total leaf count is correct.
test('an empty per-role map falls back to the unscoped total', () => {
  assert.deepEqual(largestNavigationProjection({}, 59), { role: null, count: 59 });
});

// A tie is broken toward whichever role reduce reaches second (deterministic first-role
// selection is not a documented guarantee); the point under test is that a real role is
// picked at all instead of staying null.
test('a single role with any real count beats the null fallback', () => {
  const result = largestNavigationProjection({ solo: ['a', 'b', 'c'] }, 59);
  assert.equal(result.role, 'solo');
  assert.equal(result.count, 3);
});
