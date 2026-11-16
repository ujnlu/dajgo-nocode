import assert from 'node:assert/strict';
import test from 'node:test';
import { createRepairContract } from '../packages/shared/scripts/repair-contract.mjs';

// `{"issue":{"category":"identity","description":"..."}}` was rejected as
// "issue is required" — the field was right there, only the wrong type. A gate that
// reports a present-but-malformed field as absent sends the reader looking for a key
// they already wrote.

const SUMMARY = 'missing-active-role-projection:admin,content_manager';

test('a wrong-typed issue says so, and shows the shape that works', () => {
  assert.throws(
    () =>
      createRepairContract({
        scopeIndex: {},
        request: { issue: { category: 'identity', description: SUMMARY } },
      }),
    error => {
      assert.match(error.message, /^REPAIR_REQUEST_INVALID/u);
      assert.match(error.message, /received object/u);
      assert.doesNotMatch(error.message, /issue is required/u);
      // The working shape is shown, not described.
      assert.match(error.message, /\{"issue":"/u);
      return true;
    },
  );
});

test('an absent issue is reported as absent, not as a type error', () => {
  assert.throws(
    () => createRepairContract({ scopeIndex: {}, request: {} }),
    /received absent/u,
  );
});

test('supplying the batch alone is enough; the summary comes from it', () => {
  const contract = createRepairContract({
    scopeIndex: {},
    request: { issues: [{ code: 'IDENTITY', message: SUMMARY }] },
  });

  assert.equal(contract.issue, SUMMARY);
});

test('a plain string issue still works unchanged', () => {
  const contract = createRepairContract({ scopeIndex: {}, request: { issue: SUMMARY } });

  assert.equal(contract.issue, SUMMARY);
});

// A recorded production failure: `complete-release` printed its causes as
// `problems`, the repair turn passed that list to `begin-repair`, and the gate
// answered `REPAIR_REQUEST_INVALID: issue is required` for a request that stated
// four causes. The workflow's own failure vocabulary must be readable back.
const GATE_PROBLEMS = [
  'desktop.identityFailures: missing-active-role-projection:admin,content_manager',
  'desktop.unverifiedBusinessActionTargets: digital-memorial-operations-dashboard:新增逝者02',
  'mobile.identityFailures: missing-active-role-projection:admin,content_manager',
  'mobile.unverifiedBusinessActionTargets: digital-memorial-operations-dashboard:新增逝者02',
];

test("a gate failure's own problems list is a valid issue batch", () => {
  const contract = createRepairContract({ scopeIndex: {}, request: { problems: GATE_PROBLEMS } });

  assert.equal(contract.issue, GATE_PROBLEMS[0]);
  assert.equal(contract.issueBatch.ordinary.length, GATE_PROBLEMS.length);
  // Four ordinary categories are below the batch threshold, so this is a
  // continuation handoff rather than a rejection.
  assert.equal(contract.status, 'collecting');
  assert.equal(contract.repairAuthorized, false);
});

test('an explicit issues batch still outranks problems', () => {
  const contract = createRepairContract({
    scopeIndex: {},
    request: { issues: [{ code: 'IDENTITY', message: SUMMARY }], problems: GATE_PROBLEMS },
  });

  assert.equal(contract.issue, SUMMARY);
  assert.deepEqual(contract.issueBatch.ordinary.map(item => item.code), ['IDENTITY']);
});

test('the shape error names problems alongside issue and issues', () => {
  assert.throws(
    () => createRepairContract({ scopeIndex: {}, request: { failures: ['something'] } }),
    error => {
      assert.match(error.message, /^REPAIR_REQUEST_INVALID/u);
      assert.match(error.message, /"problems"/u);
      return true;
    },
  );
});
