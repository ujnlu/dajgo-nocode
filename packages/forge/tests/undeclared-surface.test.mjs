import assert from 'node:assert/strict';
import test from 'node:test';

import { reachabilityProblems, routedPaths, undeclaredSurfaces } from '../scripts/route-reachability.mjs';

// The defect this exists for, in the shape it was delivered in.
//
// A 餐厅管理 product opened on 导入向导 — a field-mapping wizard mapping `dish_name`,
// `food_cost` and `guest_rating` onto a contract that holds none of those. It reached the
// user because every gate in `verify` walks outward from the contract and the browser pass
// builds its plan from `app.navigation`, so a page the contract has never heard of is not
// checked by anything: it is not enumerated, not projected, not opened.
const VIEWS = [
  { id: 'menu-gallery', path: '/menu-gallery' },
  { id: 'order-kanban', path: '/order-kanban' },
];

const SHELL = `
      <Route path="/"><Redirect to="/menu-gallery" /></Route>
      <Route path="/menu-gallery" component={MenuGallery} />
      <Route path="/order-kanban" component={OrderKanban} />
      <Route path="/menu-import" component={MenuImport} />
`;

test('a routed pathname no View declares is a blocking problem', () => {
  const problems = undeclaredSurfaces({
    views: VIEWS,
    routed: routedPaths(SHELL),
    files: new Set(['menu-gallery', 'order-kanban']),
  });
  assert.equal(problems.length, 1);
  assert.equal(problems[0].route, '/menu-import');
  assert.match(problems[0].problem, /a surface no View declares/u);
  assert.notEqual(problems[0].severity, 'warn', 'a page with nothing behind it is not a warning');
});

test('a page file no View declares is reported even when nothing routes it', () => {
  const problems = undeclaredSurfaces({
    views: VIEWS,
    routed: new Set(['/menu-gallery', '/order-kanban']),
    files: new Set(['menu-gallery', 'order-kanban', 'import-wizard']),
  });
  assert.deepEqual(problems.map(problem => problem.page),
    ['client/src/pages/views/import-wizard.tsx']);
});

// The exemptions, which are the whole reason this direction can be trusted. A gate that
// fails a correct page is how a gate gets disabled.
test('the redirect, detail routes and sub-surfaces of a declared View are not surfaces', () => {
  const shell = `
      <Route path="/"><Redirect to="/menu-gallery" /></Route>
      <Route path="/menu-gallery" component={MenuGallery} />
      <Route path="/order-kanban" component={OrderKanban} />
      <Route path="/order-kanban/:id" component={OrderDetail} />
      <Route path="/order-kanban/archive" component={Archive} />
  `;
  assert.deepEqual(undeclaredSurfaces({
    views: VIEWS,
    routed: routedPaths(shell),
    files: new Set(['menu-gallery', 'order-kanban']),
  }), []);
});

// Both directions come back from one call, because they are one reconciliation.
test('reachabilityProblems reports the undeclared surface beside the unreachable View', () => {
  const problems = reachabilityProblems({
    views: [...VIEWS, { id: 'waitlist-desk', path: '/waitlist-desk' }],
    navigation: [{ view: 'menu-gallery' }, { view: 'waitlist-desk' }],
    routed: routedPaths(SHELL),
    files: new Set(['menu-gallery', 'order-kanban', 'waitlist-desk', 'menu-import']),
    linked: new Set(['menu-gallery', 'order-kanban']),
  });
  assert.match(problems.find(problem => problem.view === 'waitlist-desk').problem,
    /lands on NotFound/u);
  assert.ok(problems.some(problem => problem.route === '/menu-import'));
  assert.ok(problems.some(problem => problem.page?.endsWith('menu-import.tsx')));
});

// The pack source the delivered defect came from, checked at the boundary that closes it.
// 214 of the 416 shipped packs carry `--enterprise--` capability showcases, 2121 Views in
// total; `restaurant-management` carries ten, every one over `MenuItem` because it was the
// entity to hand — including `Booking grid` and `Shift planner`, which have nothing to do
// with a dish. `projectContract` drops them before anything downstream sees them.
test('the pack capability showcases never reach the contract', async () => {
  const { projectContract } = await import('../scripts/open-shell.mjs');
  const { readFile } = await import('node:fs/promises');
  const url = new URL(
    '../../shared/IndustryPacks/tob/restaurant-management/app-definition.json',
    import.meta.url,
  );
  const pack = JSON.parse(await readFile(url, 'utf8'));
  const projected = projectContract(pack);
  assert.deepEqual(projected.views.filter(view => view.id.includes('--enterprise--')), []);
  assert.equal(projected.droppedShowcases.length, 10);
  assert.ok(projected.droppedShowcases.includes('restaurant-management--enterprise--import-wizard'));
  assert.ok(!projected.views.some(view => /Import wizard|导入向导/u.test(view.title ?? '')),
    'the import wizard is not a surface this product has');
});
