import assert from 'node:assert/strict';
import { existsSync, readFileSync } from 'node:fs';
import http from 'node:http';
import path from 'node:path';
import test from 'node:test';
import { fileURLToPath } from 'node:url';

import {
  inspectContractRoles,
  updateEntryRequired,
} from '../packages/shared/scripts/browser-qa-collector.mjs';

const here = path.dirname(fileURLToPath(import.meta.url));

test('the mobile navigation opens before the role switcher is resolved', () => {
  const source = readFileSync(path.join(
    here, '../packages/shared/scripts/browser-qa-collector.mjs',
  ), 'utf8');
  const roles = source.slice(
    source.indexOf('export async function inspectContractRoles'),
    source.indexOf('export async function inspectContractReadAccess'),
  );
  assert.ok(
    roles.indexOf('await expandRoleNavigation(page, expectedNavigation.length)')
      < roles.indexOf('const switcher = page.locator(ROLE_SWITCHER_SELECTOR)'),
    'a switcher inside the phone menu cannot be found before the menu opens',
  );
});

test('the shared role activation primitive opens collapsed mobile navigation', () => {
  const source = readFileSync(path.join(
    here, '../packages/shared/scripts/browser-qa-collector.mjs',
  ), 'utf8');
  const activation = source.slice(
    source.indexOf('async function activateRole'),
    source.indexOf('export async function selectAndWaitForRoleProjection'),
  );
  // The selector moved into `NAVIGATION_TOGGLE_SELECTOR` when every toggle call site
  // stopped taking `.first()`, so match the constant and check separately that it still
  // resolves to the marker -- a name that pointed at the wrong string would pass a text
  // match here and fail in a browser.
  assert.match(activation, /pressNavigationToggles\(page, NAVIGATION_TOGGLE_SELECTOR/u);
  assert.match(source, /export const NAVIGATION_TOGGLE_SELECTOR = '\[data-navigation-toggle="true"\]';/u);
  assert.ok(
    activation.indexOf('await pressNavigationToggles(')
      < activation.indexOf('if (await switcher.count() === 0'),
    'every audit caller gets a visible switcher before usability is decided',
  );
});

async function chromiumOrNull() {
  const modulePath = path.join(here, '../packages/shared/node_modules/playwright-core');
  if (!existsSync(modulePath)) return null;
  const loaded = await import(`${modulePath}/index.js`);
  const chromium = loaded.chromium ?? loaded.default?.chromium;
  if (!chromium || !existsSync(chromium.executablePath())) return null;
  return chromium;
}

// The rule itself, which the mutation audit has always applied and the role projection
// did not. A guard, not a detector: `updateEntryRequired` is unchanged and this passes
// against the pre-fix source too. It is here because the fix is "apply this rule in the
// second place as well", and a rule nobody had written down is easy to quietly redefine.
// An entity the fixture stage deliberately leaves empty -- one holding
// submitted personal records writes `mode: "empty-state"` with the reason "fabricating
// those is worse than a surface that opens empty" -- has no row to hang an edit control
// on, so the absent control is a fact about the data and not a defect in the page.
test('an empty state excuses a missing update entry only when the fixture plan allows it', () => {
  assert.equal(updateEntryRequired({ allowEmptyUpdate: true, hasVisibleEmptyState: true }), false);
  assert.equal(updateEntryRequired({ allowEmptyUpdate: true, hasVisibleEmptyState: false }), true);
  assert.equal(updateEntryRequired({ allowEmptyUpdate: false, hasVisibleEmptyState: true }), true);
  assert.equal(updateEntryRequired({ allowEmptyUpdate: false, hasVisibleEmptyState: false }), true);
});

// One page, two roles, a real switcher. The navigations differ on purpose: two roles
// whose whole projection is byte-identical trip `duplicateRoleProjectionFailures`, which
// is a different check and would drown the one under test.
const page = ({ body }) => `<!doctype html><meta charset="utf-8">
<select data-role-switcher="true" data-active-role="clerk" id="switcher">
  <option value="clerk">Clerk</option>
  <option value="manager">Manager</option>
</select>
<nav>
  <a data-view-target="operations" href="#operations">Operations</a>
  <a data-view-target="reports" href="#reports" id="reports-link">Reports</a>
</nav>
<div data-view-id="operations">${body}</div>
<script>
  const sw = document.getElementById('switcher');
  function applyRole(role) {
    sw.value = role;
    sw.setAttribute('data-active-role', role);
    document.getElementById('reports-link').style.display = role === 'manager' ? '' : 'none';
  }
  applyRole('clerk');
  sw.addEventListener('change', () => applyRole(sw.value));
</script>`;

// What a generated consumer app actually renders for an entity the fixture stage refused
// to fabricate: the marker, a sentence, and no row to edit.
const EMPTY_STATE_PAGE = page({
  body: '<div data-empty-state="true">还没有杯测预约。这里会显示已经建立的记录。</div>',
});

// The control: the same view with real rows and still no way to edit one. Nothing about
// the data excuses this, and the check must keep reporting it. Passes pre-fix as well --
// it exists to catch a forgiveness that grew too wide, not to detect the fix.
const POPULATED_PAGE = page({
  body: '<div data-record-id="t-1">Alice · 2 people</div><div data-record-id="t-2">Bob · 4 people</div>',
});

function serveOnce(pagesByPath) {
  return new Promise(resolve => {
    const server = http.createServer((request, response) => {
      response.writeHead(200, { 'Content-Type': 'text/html' });
      response.end(pagesByPath[request.url] ?? pagesByPath['/'] ?? '');
    });
    server.listen(0, '127.0.0.1', () => resolve(server));
  });
}

const EXPECTATIONS = {
  roles: ['clerk', 'manager'],
  navigationByRole: { clerk: ['operations'], manager: ['operations', 'reports'] },
  strictRoleProjection: false,
  mutationViews: [{
    viewId: 'operations',
    entity: 'Tasting',
    create: false,
    update: true,
    createRoles: [],
    updateRoles: ['manager'],
    allowEmptyUpdate: true,
  }],
};

async function inspect(html) {
  const chromium = await chromiumOrNull();
  if (!chromium) return null; // no browser installed here; the source and fixture still built
  const server = await serveOnce({ '/': html });
  const browser = await chromium.launch();
  try {
    const { port } = server.address();
    const target = `http://127.0.0.1:${port}/`;
    const tab = await browser.newPage();
    const navigationErrorState = { suppressExpectedNavigationErrors: false, ignoreFailedFetchUntil: 0 };
    return await inspectContractRoles(tab, target, EXPECTATIONS, null, navigationErrorState);
  } finally {
    await browser.close();
    server.close();
  }
}

// The failure this test exists for, measured on a generated coffee app before the fix:
// `role-update-action-mismatch:shopkeeper:view=tasting-console:expected=true:actual=false
// :searched=[data-view-id="tasting-console"]:buttons-found=(none)` -- a release blocker
// on a page the mutation audit passed, in the same run, over the same DOM.
test('a legitimately empty view is not reported as missing its update control', async () => {
  const failures = await inspect(EMPTY_STATE_PAGE);
  if (failures === null) return;
  assert.deepEqual(failures.filter(item => item.startsWith('role-update-action-mismatch')), [],
    'an entity the fixture plan seeds as empty-state has no row to edit');
});

test('a view with rows and no update control is still reported', async () => {
  const failures = await inspect(POPULATED_PAGE);
  if (failures === null) return;
  const reported = failures.filter(item => item.startsWith('role-update-action-mismatch'));
  assert.equal(reported.length, 1, `expected exactly one, got ${JSON.stringify(failures)}`);
  assert.match(reported[0], /^role-update-action-mismatch:manager:view=operations:expected=true:actual=false/u);
});

// The forgiveness is one-directional. `clerk` holds no update grant, so an update control
// in front of it would be a leak, and an empty list is no excuse for one. Also a guard:
// true before the fix, and the half of it most easily lost by writing the excuse as a
// plain `!==` bypass instead of the `expectedUpdate && !updateVisible` it is.
test('the empty-state excuse never hides an update control a role must not have', async () => {
  const chromium = await chromiumOrNull();
  if (!chromium) return;
  const leaking = page({
    body: '<div data-empty-state="true">还没有记录。</div>'
      + '<button data-business-capability="update">编辑</button>',
  });
  const server = await serveOnce({ '/': leaking });
  const browser = await chromium.launch();
  try {
    const { port } = server.address();
    const tab = await browser.newPage();
    const navigationErrorState = { suppressExpectedNavigationErrors: false, ignoreFailedFetchUntil: 0 };
    const failures = await inspectContractRoles(
      tab, `http://127.0.0.1:${port}/`, EXPECTATIONS, null, navigationErrorState,
    );
    const reported = failures.filter(item => item.startsWith('role-update-action-mismatch'));
    assert.equal(reported.length, 1, `expected exactly one, got ${JSON.stringify(failures)}`);
    assert.match(reported[0], /^role-update-action-mismatch:clerk:view=operations:expected=false:actual=true/u);
  } finally {
    await browser.close();
    server.close();
  }
});
