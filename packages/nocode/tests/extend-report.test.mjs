// forge's `extend` says "add these routes to App.tsx yourself"; this layer's re-render has
// already done it by the time the result prints. One statement, the true one.
import test from 'node:test';
import assert from 'node:assert/strict';
import { routedByRender } from '../scripts/lib/extend-report.mjs';

test('addTheseRoutes becomes routed once the re-render has written App.tsx', () => {
  const out = routedByRender({
    status: 'ok', entities: 18,
    addTheseRoutes: ['<Route path="/referral-records" component={ReferralRecordsView} />'],
    note: 'Add these routes to client/src/App.tsx yourself — it is yours by now',
  });
  assert.equal(out.addTheseRoutes, undefined);
  assert.equal(out.note, undefined);
  assert.equal(out.routed.count, 1);
  assert.match(out.routed.note, /Already written into client\/src\/App\.tsx/u);
  assert.equal(out.entities, 18);
});

test('a result without routes passes through untouched', () => {
  const extended = { status: 'ok', added: { entities: ['X'] } };
  assert.equal(routedByRender(extended), extended);
  assert.equal(routedByRender(null), null);
});
