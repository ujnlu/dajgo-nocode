import assert from 'node:assert/strict';
import test from 'node:test';
import { navigationViewIdsForRole } from '../packages/shared/scripts/browser-qa-collector.mjs';

// A Dashboard view rendering three entities -- `entities: ['SalesOpportunity',
// 'BanquetOrder', 'DiningTable']` -- reads `entity: 'SalesOpportunity'` for its
// singular, compiler-synthesized `entityName` (always entities[0]). A role that can
// read BanquetOrder and DiningTable but not SalesOpportunity legitimately belongs on
// this page -- found live on a hotel-operations app where `service-manager` reads
// BanquetOrder/DiningTable, not SalesOpportunity, and the page is entirely about
// banquet bookings and table availability. Gating on `entityName` alone read the role
// as unauthorized for a view it correctly renders.
test('a role reachable via a non-first entity is still granted the view', () => {
  const navigation = [{
    viewId: 'banquet-booking-desk',
    entityName: 'SalesOpportunity',
    entityNames: ['SalesOpportunity', 'BanquetOrder', 'DiningTable'],
    entityCapability: 'read',
    roles: ['banquet-sales', 'service-manager'],
  }];
  const roleContract = {
    roles: {
      'service-manager': { entities: { BanquetOrder: { read: true }, DiningTable: { read: true } } },
    },
  };
  assert.deepEqual(
    navigationViewIdsForRole(navigation, 'service-manager', roleContract),
    ['banquet-booking-desk'],
  );
});

// The mirror case: a role that can read only the first-listed entity, and none of the
// others, is still correctly excluded when it also has no access to the rest.
test('a role reachable via none of the entities is excluded', () => {
  const navigation = [{
    viewId: 'banquet-booking-desk',
    entityName: 'SalesOpportunity',
    entityNames: ['SalesOpportunity', 'BanquetOrder', 'DiningTable'],
    entityCapability: 'read',
    roles: ['banquet-sales', 'service-manager'],
  }];
  const roleContract = {
    roles: {
      finance: { entities: { InvoiceBillingProfile: { read: true } } },
    },
  };
  assert.deepEqual(navigationViewIdsForRole(navigation, 'finance', roleContract), []);
});

// A navigation item built without `entityNames` (any caller outside this module's own
// `navigation.map`) falls back to the single `entityName` exactly as before -- no
// behavior change for callers that never adopted the plural field.
test('a navigation item with no entityNames falls back to entityName unchanged', () => {
  const navigation = [{
    viewId: 'solo-entity-view',
    entityName: 'DiningPeriod',
    entityCapability: 'read',
    roles: ['hotel-admin'],
  }];
  const roleContract = { roles: { 'hotel-admin': { entities: { DiningPeriod: { read: true } } } } };
  assert.deepEqual(
    navigationViewIdsForRole(navigation, 'hotel-admin', roleContract),
    ['solo-entity-view'],
  );
});
