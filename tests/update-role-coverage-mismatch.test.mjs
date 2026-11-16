import assert from 'node:assert/strict';
import test from 'node:test';
import { updateRoleCoversMutation } from '../packages/shared/scripts/browser-qa-collector.mjs';

// `inspectContractMutationSurfaces` activates one role per view and audits both create
// and update against it. The role is `createRoles[0]` when create is possible at all --
// correct for the create check, but a role with create and not update (a valid split:
// front desk logs records, back office edits them) then fails the update check
// unconditionally, because it asks "does *this* role see an update entry" while the
// view only ever promised "*some* role can update."
//
// Found live: a hotel app's `订金统计表` (deposit-summary-report) is reachable by
// `reservation-agent` (create only) and `finance` (create + update). `mutationRole`
// picked `reservation-agent` (first in `createRoles`), and the update check demanded an
// update button that role correctly does not have -- `deposit-summary-report:missing
// update entry`, a false positive.
test('a create-only role does not trigger a missing-update false positive', () => {
  assert.equal(
    updateRoleCoversMutation({ updateRoles: ['finance'], mutationRole: 'reservation-agent' }),
    false,
  );
});

// The role actually being tested has update -- the ordinary, most common case.
test('a role with real update access is covered', () => {
  assert.equal(
    updateRoleCoversMutation({ updateRoles: ['finance'], mutationRole: 'finance' }),
    true,
  );
});

// No reachable role has update at all is a different, real problem (a view/role-grant
// mismatch, not a single-role testing blind spot) and must still be caught.
test('no role anywhere having update is still flagged', () => {
  assert.equal(
    updateRoleCoversMutation({ updateRoles: [], mutationRole: 'hotel-admin' }),
    true,
  );
});
