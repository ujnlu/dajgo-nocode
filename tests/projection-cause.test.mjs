import assert from 'node:assert/strict';
import test from 'node:test';

import {
  creationProjectionCause,
  creationProjectionFailure,
  domainProceduresFromUrl,
} from '../packages/shared/scripts/browser-qa-collector.mjs';

// A recorded release reported `digital-memorial-portal-tributes:create-not-persisted`
// and nothing else. Three unrelated defects produce that one code, so the repair had
// to guess which one it was looking at.
test('a create that never reached the server says so', () => {
  const cause = creationProjectionCause([{ procedure: 'manusDomain.list', status: 200 }]);

  assert.match(cause, /no create request reached/u);
  // Named as the authored API rather than the plumbing under it. This used to demand
  // `manusDomain.create.useMutation`, which is exactly what `useCreateRecord` wraps
  // and what the brief tells the author not to reimplement -- a measured run read that
  // message, went hunting for raw tRPC in the source, and carried the same failure
  // through six browser passes. So both halves are asserted: the hook it should reach
  // for, and the plumbing it must not be sent to.
  assert.match(cause, /useCreateRecord/u, 'the message must name the fix');
  assert.doesNotMatch(cause, /useMutation/u, 'and must not send the author to raw tRPC');
});

test('a create the server rejected reports its status', () => {
  const cause = creationProjectionCause([
    { procedure: 'manusDomain.create', status: 400 },
    { procedure: 'manusDomain.list', status: 200 },
  ]);

  assert.match(cause, /answered 400/u);
  assert.doesNotMatch(cause, /only changed local state/u, 'a sent request is not local state');
});

test('a create the server accepted points at the query, not the mutation', () => {
  const cause = creationProjectionCause([{ procedure: 'manusDomain.create', status: 200 }]);

  assert.match(cause, /invalidate or refetch/u);
  assert.match(cause, /filter/u, 'a tenant or status filter hides an accepted row just as well');
});

test('the three causes are distinguishable from each other', () => {
  const causes = [
    creationProjectionCause([]),
    creationProjectionCause([{ procedure: 'manusDomain.create', status: 500 }]),
    creationProjectionCause([{ procedure: 'manusDomain.create', status: 200 }]),
  ];

  assert.equal(new Set(causes).size, 3);
});

// httpBatchLink puts a whole batch in one comma-separated path, so a create batched
// with its list query must still be seen.
test('a batched procedure path yields every procedure in it', () => {
  assert.deepEqual(domainProceduresFromUrl('/api/trpc/manusDomain.create,manusDomain.list?batch=1'), [
    'manusDomain.create',
    'manusDomain.list',
  ]);
  assert.deepEqual(domainProceduresFromUrl('http://localhost:5173/api/trpc/manusDomain.update'), [
    'manusDomain.update',
  ]);
  assert.deepEqual(domainProceduresFromUrl('/assets/index.js'), []);
  assert.deepEqual(domainProceduresFromUrl('not a url'), []);
});

// The cause is appended to the existing code, and two consumers parse that string:
// one takes the viewId before the first colon, the other only reads
// `state-transition:` prefixed entries. Neither may be disturbed by the suffix.
test('the failure code still leads the string it is parsed from', () => {
  const failure = `tributes:${creationProjectionFailure({
    visibleBeforeReload: true,
    visibleAfterReload: false,
  })} -- ${creationProjectionCause([])}`;

  assert.equal(failure.split(':')[0], 'tributes');
  assert.ok(failure.startsWith('tributes:create-not-persisted'));
  assert.equal(failure.startsWith('state-transition:'), false);
});
