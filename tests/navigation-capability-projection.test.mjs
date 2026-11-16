import assert from 'node:assert/strict';
import { mkdir, mkdtemp, writeFile } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import path from 'node:path';
import test from 'node:test';

import {
  loadContractExpectations,
  navigationViewIdsForRole,
} from '../packages/shared/scripts/browser-qa-collector.mjs';

// Measured on a generated consumer coffee app. `visitor` holds
// `Tasting: {read: false, create: true}`; the booking page is an `EntityList`, so the
// projection asked the only question it knew -- can this role read? -- and answered that
// the navigation should not list it. The app listed it, the renderer served that role a
// working booking form, and the run failed on `role-navigation-mismatch`, naming the
// navigation as the thing to fix when removing the entry would have deleted the only
// route to a grant the contract makes.
const BOOKING_NAVIGATION = [{
  viewId: 'tasting-console',
  entityName: 'Tasting',
  entityCapability: ['read', 'create'],
  roles: [],
}];

const ROLE_CONTRACT = {
  defaultRole: 'visitor',
  roles: {
    visitor: { entities: { Tasting: { read: false, create: true } } },
    auditor: { entities: { Tasting: { update: true } } },
    shopkeeper: { access: '*' },
  },
};

test('a role that may create but not read reaches the view it creates on', () => {
  assert.deepEqual(
    navigationViewIdsForRole(BOOKING_NAVIGATION, 'visitor', ROLE_CONTRACT),
    ['tasting-console'],
  );
});

// The teeth this keeps -- a guard, true before the change as well. `read` and `create`
// are the two capabilities the renderer has a surface for -- a list and a form. A role holding only `update` still lands on the read
// gate, so admitting it would be admitting a denial page, and the check must still say so.
test('a role holding only update does not reach a view it cannot read', () => {
  assert.deepEqual(navigationViewIdsForRole(BOOKING_NAVIGATION, 'auditor', ROLE_CONTRACT), []);
});

// A form serves creation and nothing else, so a bare read grant does not earn the entry.
// `loadContractExpectations` gives an `EntityForm` the one-member list for exactly this.
// Another guard: the easy way to write this change is one list for every view type, and
// that would admit a read-only role to a form it cannot use.
test('a read-only role does not reach a view that only creates', () => {
  const formNavigation = [{
    viewId: 'booking-form', entityName: 'Tasting', entityCapability: ['create'], roles: [],
  }];
  const readerContract = { roles: { reader: { entities: { Tasting: { read: true } } } } };
  assert.deepEqual(navigationViewIdsForRole(formNavigation, 'reader', readerContract), []);
});

// Every caller outside this module passes a plain string, and those keep their meaning.
// A guard on the normalization, not a detector: both halves already held pre-fix.
test('a single capability string is read as a one-member list', () => {
  const readOnly = [{
    viewId: 'tasting-console', entityName: 'Tasting', entityCapability: 'read', roles: [],
  }];
  assert.deepEqual(navigationViewIdsForRole(readOnly, 'visitor', ROLE_CONTRACT), []);
  assert.deepEqual(navigationViewIdsForRole(readOnly, 'shopkeeper', ROLE_CONTRACT), ['tasting-console']);
});

// The other half: which list each view type is given in the first place.
test('the contract gives a form the create list and every other view both', async () => {
  const appRoot = await mkdtemp(path.join(tmpdir(), 'nav-capability-'));
  await mkdir(path.join(appRoot, 'industry'), { recursive: true });
  await writeFile(path.join(appRoot, 'industry/final-app-definition.json'), JSON.stringify({
    app: {
      entities: [{ name: 'Tasting', fields: [{ name: 'guestName', type: 'text' }] }],
      roles: ROLE_CONTRACT,
      views: [
        { id: 'tasting-console', type: 'EntityList', entity: 'Tasting' },
        { id: 'booking-form', type: 'EntityForm', entity: 'Tasting' },
      ],
      navigation: [{ view: 'tasting-console' }, { view: 'booking-form' }],
    },
  }));
  const expectations = await loadContractExpectations(appRoot);
  assert.deepEqual(
    expectations.navigation.map(item => [item.viewId, item.entityCapability]),
    [['tasting-console', ['read', 'create']], ['booking-form', ['create']]],
  );
  // And the projection that follows from it: the visitor reaches both -- the list
  // because it can create there, the form because that is all a form is for.
  assert.deepEqual(expectations.navigationByRole.visitor, ['booking-form', 'tasting-console']);
  assert.deepEqual(expectations.navigationByRole.auditor, []);
});

// Widening reachability moved a second thing nobody asked it to move. The navigation
// pass picks its persona off the same list, so `tasting-console` -- reachable by a
// create-only visitor -- got audited as that visitor, and the audit then held the create
// form to the list's declared projection: `did not render declared field status`, on a
// field the form drops on purpose, plus an unverified `create:保存` because the label the
// navigation pass saw belonged to the form and the one the mutation pass exercised
// belonged to the dialog. Two release blockers, one wrong persona, no product defect.
test('a view a role can only create on is audited as a role that can read it', async () => {
  const appRoot = await mkdtemp(path.join(tmpdir(), 'audit-persona-'));
  await mkdir(path.join(appRoot, 'industry'), { recursive: true });
  await writeFile(path.join(appRoot, 'industry/final-app-definition.json'), JSON.stringify({
    app: {
      entities: [
        { name: 'Tasting', fields: [{ name: 'guestName', type: 'text' }] },
        { name: 'Bean', fields: [{ name: 'beanName', type: 'text' }] },
      ],
      roles: {
        defaultRole: 'visitor',
        roles: {
          visitor: { entities: { Tasting: { create: true }, Bean: { read: true } } },
          shopkeeper: { access: '*' },
        },
      },
      views: [
        { id: 'tasting-console', type: 'EntityList', entity: 'Tasting' },
        { id: 'bean-list', type: 'EntityList', entity: 'Bean' },
        { id: 'booking-form', type: 'EntityForm', entity: 'Tasting' },
      ],
      navigation: [{ view: 'tasting-console' }, { view: 'bean-list' }, { view: 'booking-form' }],
    },
  }));
  const byId = Object.fromEntries(
    (await loadContractExpectations(appRoot)).navigation.map(item => [item.viewId, item]),
  );
  // Reachable by both, readable by one. The entry stays; the audit browses as the reader.
  assert.deepEqual(byId['tasting-console'].roles, ['visitor', 'shopkeeper']);
  assert.deepEqual(byId['tasting-console'].auditRoles, ['shopkeeper']);
  // A view the visitor can read is unchanged -- no persona is taken away from it.
  assert.deepEqual(byId['bean-list'].auditRoles, ['visitor', 'shopkeeper']);
  // The reader set is intersected with the reachable set, never unioned with it. That is
  // what keeps a read-only role out of a form's audit personas: it is not in `roles` to
  // begin with, so no amount of read grant can put it there. Here the wildcard shopkeeper
  // is the one role that both reaches the form and can read what it writes.
  assert.deepEqual(byId['booking-form'].roles, ['visitor', 'shopkeeper']);
  assert.deepEqual(byId['booking-form'].auditRoles, ['shopkeeper']);
});

// The fallback, which the fixture above cannot reach because its wildcard role can read
// everything. Strip the wildcard and the submission view has no reader at all -- and the
// audit still has to browse as somebody, so the reachable set has to come back whole
// rather than as the empty list a plain filter would hand over.
test('a view no role can read is still audited, as the role that reaches it', async () => {
  const appRoot = await mkdtemp(path.join(tmpdir(), 'audit-no-reader-'));
  await mkdir(path.join(appRoot, 'industry'), { recursive: true });
  await writeFile(path.join(appRoot, 'industry/final-app-definition.json'), JSON.stringify({
    app: {
      entities: [
        { name: 'Tasting', fields: [{ name: 'guestName', type: 'text' }] },
        { name: 'Bean', fields: [{ name: 'beanName', type: 'text' }] },
      ],
      roles: {
        defaultRole: 'visitor',
        roles: {
          visitor: { entities: { Tasting: { create: true }, Bean: { read: true } } },
          clerk: { entities: { Bean: { read: true, update: true } } },
        },
      },
      views: [
        { id: 'booking-form', type: 'EntityForm', entity: 'Tasting' },
        { id: 'bean-list', type: 'EntityList', entity: 'Bean' },
      ],
      navigation: [{ view: 'booking-form' }, { view: 'bean-list' }],
    },
  }));
  const byId = Object.fromEntries(
    (await loadContractExpectations(appRoot)).navigation.map(item => [item.viewId, item]),
  );
  assert.deepEqual(byId['booking-form'].roles, ['visitor']);
  assert.deepEqual(byId['booking-form'].auditRoles, ['visitor']);
});

test('browser QA includes synthesized destinations without overriding declared role bounds', async t => {
  const { rm } = await import('node:fs/promises');
  const root = await mkdtemp(path.join(tmpdir(), 'browser-compiled-nav-'));
  t.after(() => rm(root, { recursive: true, force: true }));
  await mkdir(path.join(root, 'industry'), { recursive: true });
  await mkdir(path.join(root, 'client/src'), { recursive: true });
  const navigation = [{ view: 'staff-desk', roles: ['shopkeeper'] }];
  await writeFile(path.join(root, 'industry/final-app-definition.json'), JSON.stringify({
    app: {
      entities: [{ name: 'Tasting', fields: [{ name: 'guestName', type: 'text' }] }],
      roles: ROLE_CONTRACT,
      views: [
        { id: 'staff-desk', type: 'EntityList', entity: 'Tasting' },
        { id: 'booking-form', type: 'EntityForm', entity: 'Tasting' },
      ],
      navigation,
    },
  }));
  await writeFile(path.join(root, 'client/src/App.tsx'), '<ViewNav entries={CONTRACT.navigation} />');
  const compiled = { navigation: [
    { view: 'staff-desk', roles: [] },
    { view: 'booking-form', roles: ['visitor'] },
    { view: 'undeclared-page', roles: [] },
  ] };
  await writeFile(path.join(root, 'client/src/contract.ts'),
    'export const CONTRACT: AppContract = ' + JSON.stringify(compiled, null, 2) + ' as const;\n');
  const expectations = await loadContractExpectations(root);
  assert.deepEqual(expectations.navigationByRole.visitor, ['booking-form']);
  assert.deepEqual(expectations.navigationByRole.shopkeeper, ['staff-desk']);
  assert.deepEqual(expectations.navigation.map(item => item.viewId), ['staff-desk', 'booking-form']);
});
