import assert from 'node:assert/strict';
import test from 'node:test';
import * as destinations from '../template-fragment/structures/view-destinations.ts';

const allowed = ['/dashboard', '/clients', '/client-detail'];
const destination = next => destinations.authorizedSignInDestination?.(next, allowed);

test('changing account cannot return STAFF to the previous administrators page', () => {
  assert.equal(destination('/admin/admins.php'), '/');
  assert.equal(destination('/clients?status=active#list'), '/clients?status=active#list');
});

test('sign-in rejects outside origins, unknown paths and login loops', () => {
  for (const next of [null, '', 'https://outside.example/', '//outside.example/', '/\\outside.example/', '/unknown', '/login']) {
    assert.equal(destination(next), '/', String(next));
  }
});

test('reachable record detail paths keep the selected record', () => {
  assert.equal(destination('/client-detail/member-123'), '/client-detail/member-123');
  assert.equal(destination('/clients-evil'), '/');
});
