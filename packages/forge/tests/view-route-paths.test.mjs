// The URL a View answers at, when the request already stated it.
//
// A View id is one ascii segment because it is also a page filename and a component name.
// The route is not: a request that states `/report/reserve` had it slugified to the id
// `report-reserve` and the product answered at `/report-reserve` — 59 routes, 59 flattened,
// and a review of the delivered console scored the routing dimension 5 of 15 citing that
// exact pair. These fix the two halves that had to be right for `route` to be honoured:
// which routes are usable at all, and that everything downstream resolves them the same way.

import assert from 'node:assert/strict';
import test from 'node:test';
import { routeRefusal, viewRoutePaths } from '../scripts/lib/contract-commands.mjs';

test('a stated route is the path, verbatim, tree and all', () => {
  const { paths, refused } = viewRoutePaths([
    { id: 'report-reserve', route: '/report/reserve' },
    { id: 'order-reserved', route: '/order/reserved' },
  ]);
  assert.equal(paths.get('report-reserve'), '/report/reserve');
  assert.equal(paths.get('order-reserved'), '/order/reserved');
  assert.deepEqual(refused, []);
});

test('a View that states no route keeps the id-path it always had', () => {
  const { paths } = viewRoutePaths([{ id: 'dish-list' }, { id: 'staff-list', route: '/staff' }]);
  assert.equal(paths.get('dish-list'), '/dish-list');
  assert.equal(paths.get('staff-list'), '/staff');
});

test('every refusal is a route somebody wrote, so each says which and why', () => {
  const { paths, refused } = viewRoutePaths([
    { id: 'ok', route: '/order/reserved' },
    { id: 'cjk', route: '/报表/预订' },
    { id: 'param', route: '/orders/:id' },
    { id: 'root', route: '/' },
    { id: 'signin', route: '/sign-in' },
    { id: 'trailing', route: '/order/' },
    { id: 'relative', route: 'order/reserved' },
    { id: 'dup', route: '/order/reserved' },
  ]);
  assert.deepEqual(refused.map(entry => entry.id), ['cjk', 'param', 'root', 'signin', 'trailing', 'relative', 'dup']);
  // A refused route costs the URL and never the page: each one still answers somewhere.
  for (const id of ['cjk', 'param', 'root', 'signin', 'trailing', 'relative', 'dup']) {
    assert.equal(paths.get(id), `/${id}`);
  }
  assert.equal(paths.get('ok'), '/order/reserved');
  assert.match(refused.find(entry => entry.id === 'dup').why, /already answered/u);
  assert.match(refused.find(entry => entry.id === 'param').why, /parameterised/u);
  assert.match(refused.find(entry => entry.id === 'cjk').why, /url-safe/u);
});

test('a parameterised route is refused because no gate could check it', () => {
  // `undeclaredSurfaces` skips a path carrying `:`, `*` or `?` as a detail route opened
  // from a list. A View declared at one would be a destination nothing enumerates.
  assert.match(routeRefusal('/orders/:id'), /parameterised/u);
  assert.match(routeRefusal('/orders/*'), /parameterised/u);
  assert.equal(routeRefusal('/orders/archive'), null);
});

test('an id-path is never claimed twice, whichever way the collision arrives', () => {
  // One View states `/staff` and another's id would default to exactly that. The stated
  // route wins — it is what the request asked for — and the default moves.
  const { paths, refused } = viewRoutePaths([
    { id: 'roster', route: '/staff' },
    { id: 'staff' },
  ]);
  assert.equal(paths.get('roster'), '/staff');
  assert.equal(paths.get('staff'), '/staff-2');
  assert.deepEqual(refused, []);
});

test('`route` and `path` resolve to the same string, because two stages carry two keys', () => {
  // `industry/final-app-definition.json` holds what the payload declared (`route`); the
  // compiled `contract.ts` holds what this already resolved (`path`). `route-reachability`
  // reconciles the two against `App.tsx`, and while it had its own
  // `view.path ?? '/' + view.id` it read the app-definition's Views — which carry no
  // `path` — and reported all 56 routed pages as unreachable at id-paths nothing answers.
  const declared = viewRoutePaths([{ id: 'report-reserve', route: '/report/reserve' }]);
  const compiled = viewRoutePaths([{ id: 'report-reserve', path: '/report/reserve' }]);
  assert.equal(declared.paths.get('report-reserve'), compiled.paths.get('report-reserve'));
  assert.equal(compiled.paths.get('report-reserve'), '/report/reserve');
});

// 声明赢过默认没有变;变的是被顶开的默认路径要被说出来。
test('a default path taken by another View\'s declared route is reported as shifted', () => {
  const { paths, shifted } = viewRoutePaths([
    { id: 'case-detail', type: 'EntityDetail', route: '/cases' },
    { id: 'cases', type: 'EntityList' },
  ]);
  assert.equal(paths.get('case-detail'), '/cases');
  assert.equal(paths.get('cases'), '/cases-2');
  assert.deepEqual(shifted, [{ id: 'cases', path: '/cases-2', takenBy: 'case-detail' }]);
});

test('nothing shifted when no default collides', () => {
  const { shifted } = viewRoutePaths([{ id: 'a', route: '/x' }, { id: 'b' }]);
  assert.deepEqual(shifted, []);
});
