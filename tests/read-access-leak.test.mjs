import assert from 'node:assert/strict';
import { existsSync } from 'node:fs';
import { mkdir, mkdtemp, writeFile } from 'node:fs/promises';
import http from 'node:http';
import { tmpdir } from 'node:os';
import path from 'node:path';
import test from 'node:test';
import { fileURLToPath } from 'node:url';

import {
  createGrantSurfaceFinding,
  inspectContractReadAccess,
  loadContractExpectations,
  readAccessLeakFinding,
  readAccessSurfaceOutcome,
} from '../packages/shared/scripts/browser-qa-collector.mjs';

const here = path.dirname(fileURLToPath(import.meta.url));

async function chromiumOrNull() {
  const modulePath = path.join(here, '../packages/shared/node_modules/playwright-core');
  if (!existsSync(modulePath)) return null;
  const loaded = await import(`${modulePath}/index.js`);
  const chromium = loaded.chromium ?? loaded.default?.chromium;
  if (!chromium || !existsSync(chromium.executablePath())) return null;
  return chromium;
}

// Two real pages, served over a real local origin so `page.goto` between them is a real
// navigation, not `page.setContent`'s single-document shortcut -- the whole point of this
// check is what a *direct URL navigation* shows, and sessionStorage (where the persona
// lives) only persists across that when there is a real origin to persist it against.
const HOME_PAGE = `<!doctype html><meta charset="utf-8">
<select data-role-switcher="true" data-active-role="visitor" id="switcher">
  <option value="visitor">Visitor</option>
  <option value="admin">Admin</option>
</select>
<div data-view-id="home">Home</div>
<script>
  const KEY = 'fixture-role';
  const sw = document.getElementById('switcher');
  function applyRole(role) {
    sw.value = role;
    sw.setAttribute('data-active-role', role);
    sessionStorage.setItem(KEY, role);
  }
  applyRole(sessionStorage.getItem(KEY) || 'visitor');
  sw.addEventListener('change', () => applyRole(sw.value));
</script>`;

// The bug this whole feature exists to catch, reproduced directly: a View that renders
// real records with no read gate of any kind, regardless of who is asking.
const OPERATIONS_PAGE = `<!doctype html><meta charset="utf-8">
<div data-view-id="operations">
  <div data-record-id="booking-1">Alice Chen · 555-0101</div>
  <div data-record-id="booking-2">Bob Diaz · 555-0102</div>
</div>`;

// The fixed shape: the same page, but gated -- what `<ReadGate>` produces for a denied
// role, an empty-state marker and no record ids at all.
const GATED_OPERATIONS_PAGE = `<!doctype html><meta charset="utf-8">
<div data-view-id="operations">
  <div data-empty-state="true" role="alert">Your role does not have access to this content.</div>
</div>`;

// What the real renderer produces for a route this role may not open: `RouteDenied`,
// which is a refusal and therefore carries no `data-view-id` of its own. Measured on a
// generated coffee product -- a visitor with no `Order` permission navigating straight to
// `/my-orders` gets exactly this, and the check used to see "no surface" and skip.
const ROUTE_DENIED_PAGE = `<!doctype html><meta charset="utf-8">
<div role="alert" data-route-denied="true">
  <h1>No access</h1>
  <p>Your role cannot open this page.</p>
</div>`;

// Neither a View nor a refusal. The one outcome nobody can account for, and the one the
// old `continue` reported identically to the correct refusal above.
const BLANK_PAGE = '<!doctype html><meta charset="utf-8"><div>nothing here</div>';

function serveOnce(pagesByPath) {
  return new Promise(resolve => {
    const server = http.createServer((request, response) => {
      const body = pagesByPath[request.url] ?? pagesByPath['/404'] ?? '<!doctype html><meta charset="utf-8">not found';
      response.writeHead(200, { 'Content-Type': 'text/html' });
      response.end(body);
    });
    server.listen(0, '127.0.0.1', () => resolve(server));
  });
}

// `readAccessLeakFinding` is the pure half of the check: given a role, a View, its
// entity, the record ids a browser pass actually found visible, and whether an empty
// state was showing instead, decide whether that is a leak. Real incident: a delivered
// four-view back office (a booking queue, an audit log, a content table, a capacity
// calendar) checked `canRead` in none of its views, so a visitor who navigated straight
// to any of the four by URL read every operational record on it.
test('a denied role seeing real records is a leak', () => {
  const finding = readAccessLeakFinding({
    role: 'visitor',
    viewId: 'operations',
    entity: 'BookStayPetBooking',
    recordIds: ['BS-20260825-A1B2C3', 'BS-20260825-D4E5F6'],
    emptyState: false,
  });
  assert.match(finding, /^read-access-leak:visitor:operations:BookStayPetBooking:records-visible=2$/u);
});

test('no records visible is not a leak, whatever the reason', () => {
  assert.equal(readAccessLeakFinding({
    role: 'visitor', viewId: 'operations', entity: 'BookStayPetBooking', recordIds: [], emptyState: false,
  }), null);
});

// A denied role landing on a real empty state (a filter, an actually-empty table) reads
// no records either way, but the empty-state guard exists so this stays true even if a
// future fixture happens to leave a stray falsy id in the array.
test('an empty state showing is not a leak even if the id list is not literally empty', () => {
  assert.equal(readAccessLeakFinding({
    role: 'visitor', viewId: 'operations', entity: 'BookStayPetBooking', recordIds: [null, undefined], emptyState: true,
  }), null);
});

test('falsy entries in the id list do not inflate the count', () => {
  const finding = readAccessLeakFinding({
    role: 'visitor', viewId: 'operations', entity: 'BookStayPetBooking',
    recordIds: ['BS-1', null, '', undefined, 'BS-2'], emptyState: false,
  });
  assert.match(finding, /records-visible=2$/u);
});

// The other half of the same question. Measured on a generated consumer coffee app:
// `visitor` holds `Tasting: {read: false, create: true}` and the booking page is the
// only place that grant can be spent. Before the renderer routed a create-only role to
// a form, that page answered "当前角色无权查看此内容。" -- a contract promising a booking
// and a product refusing one, with no check anywhere that read it as a defect.
test('a create grant with no way to create is a finding', () => {
  assert.equal(createGrantSurfaceFinding({
    role: 'visitor', viewId: 'tasting-console', entity: 'Tasting',
    createGranted: true, hasCreateSurface: false,
  }), 'create-grant-unreachable:visitor:tasting-console:Tasting');
});

test('a create grant the page actually serves is not a finding', () => {
  assert.equal(createGrantSurfaceFinding({
    role: 'visitor', viewId: 'tasting-console', entity: 'Tasting',
    createGranted: true, hasCreateSurface: true,
  }), null);
});

// The common case by far: a role denied read that was never promised a create either.
// A locked page is correct, and this must not read it as a broken one.
test('a role with no create grant is never asked whether the page serves one', () => {
  assert.equal(createGrantSurfaceFinding({
    role: 'visitor', viewId: 'operations', entity: 'BookStayPetBooking',
    createGranted: false, hasCreateSurface: false,
  }), null);
});

async function root() {
  return mkdtemp(path.join(tmpdir(), 'read-access-'));
}

async function writeContract(appRoot, app) {
  await mkdir(path.join(appRoot, 'industry'), { recursive: true });
  await writeFile(path.join(appRoot, 'industry/final-app-definition.json'), JSON.stringify({ app }));
}

const TWO_ROLES = {
  visitor: { entities: { BookStayPetBooking: { read: false } } },
  admin: { access: '*' },
};

// The real shape: `operations` is navigated but declares neither create nor update, so
// it never appeared in `mutationViews` before this -- a pure-read internal surface was
// invisible to every role/permission check this pipeline had.
test('a read-only navigated View with a denied role is named, even with no mutation of its own', async () => {
  const appRoot = await root();
  await writeContract(appRoot, {
    entities: [{ name: 'BookStayPetBooking', fields: [{ name: 'customerName', type: 'text' }] }],
    roles: TWO_ROLES,
    views: [{ id: 'operations', type: 'EntityList', entity: 'BookStayPetBooking' }],
    navigation: [{ view: 'operations', roles: ['admin'] }],
  });
  const expectations = await loadContractExpectations(appRoot);
  // `createGrantedRoles` is empty here because this visitor holds no create grant: the
  // read denial is the whole of the restriction, and there is no second question to ask.
  assert.deepEqual(expectations.readRestrictedViews, [
    {
      viewId: 'operations', entity: 'BookStayPetBooking',
      deniedRoles: ['visitor'], createGrantedRoles: [],
    },
  ]);
});

test('a View every declared role can read names nothing', async () => {
  const appRoot = await root();
  await writeContract(appRoot, {
    entities: [{ name: 'ServicePolicy', fields: [{ name: 'title', type: 'text' }] }],
    roles: {
      visitor: { entities: { ServicePolicy: { read: true } } },
      admin: { access: '*' },
    },
    views: [{ id: 'home', type: 'EntityList', entity: 'ServicePolicy' }],
    navigation: [{ view: 'home', roles: ['visitor', 'admin'] }],
  });
  const expectations = await loadContractExpectations(appRoot);
  assert.deepEqual(expectations.readRestrictedViews, []);
});

test('a single-role product (no switcher, nothing to leak between roles) names nothing', async () => {
  const appRoot = await root();
  await writeContract(appRoot, {
    entities: [{ name: 'BookStayPetBooking', fields: [{ name: 'customerName', type: 'text' }] }],
    roles: { admin: { access: '*' } },
    views: [{ id: 'operations', type: 'EntityList', entity: 'BookStayPetBooking' }],
    navigation: [{ view: 'operations', roles: ['admin'] }],
  });
  const expectations = await loadContractExpectations(appRoot);
  assert.deepEqual(expectations.roles, []);
  assert.deepEqual(expectations.readRestrictedViews, []);
});

test('a build with no contract at all declines rather than throwing', async () => {
  const appRoot = await root();
  const expectations = await loadContractExpectations(appRoot);
  assert.deepEqual(expectations.readRestrictedViews, []);
});

// End to end, in a real browser: the visible switch, the real direct navigation, the
// real DOM read -- everything the pure-logic tests above assume works correctly.
const EXPECTATIONS = {
  roles: ['visitor', 'admin'],
  readRestrictedViews: [{ viewId: 'operations', entity: 'BookStayPetBooking', deniedRoles: ['visitor'] }],
};

test('a real browser catches the unguarded page: visitor sees the operations records', async () => {
  const chromium = await chromiumOrNull();
  if (!chromium) return; // no browser installed here; the source and fixture still built
  const server = await serveOnce({ '/': HOME_PAGE, '/operations': OPERATIONS_PAGE });
  const browser = await chromium.launch();
  try {
    const { port } = server.address();
    const targetUrl = `http://127.0.0.1:${port}/`;
    const page = await browser.newPage();
    const navigationErrorState = { suppressExpectedNavigationErrors: false, ignoreFailedFetchUntil: 0 };
    const findings = await inspectContractReadAccess(page, targetUrl, EXPECTATIONS, null, navigationErrorState);
    assert.deepEqual(findings, ['read-access-leak:visitor:operations:BookStayPetBooking:records-visible=2']);
  } finally {
    await browser.close();
    server.close();
  }
});

test('a real browser finds nothing once the page is gated (the ReadGate shape)', async () => {
  const chromium = await chromiumOrNull();
  if (!chromium) return;
  const server = await serveOnce({ '/': HOME_PAGE, '/operations': GATED_OPERATIONS_PAGE });
  const browser = await chromium.launch();
  try {
    const { port } = server.address();
    const targetUrl = `http://127.0.0.1:${port}/`;
    const page = await browser.newPage();
    const navigationErrorState = { suppressExpectedNavigationErrors: false, ignoreFailedFetchUntil: 0 };
    const findings = await inspectContractReadAccess(page, targetUrl, EXPECTATIONS, null, navigationErrorState);
    assert.deepEqual(findings, []);
  } finally {
    await browser.close();
    server.close();
  }
});

// A role the check never activates (nothing in `readRestrictedViews` denies `admin`)
// is left untouched -- confirms the loop only spends browser time on roles that are
// actually in question, not every declared role.
test('a real browser never switches to a role nothing denies', async () => {
  const chromium = await chromiumOrNull();
  if (!chromium) return;
  const server = await serveOnce({ '/': HOME_PAGE, '/operations': OPERATIONS_PAGE });
  const browser = await chromium.launch();
  try {
    const { port } = server.address();
    const targetUrl = `http://127.0.0.1:${port}/`;
    const page = await browser.newPage();
    const navigationErrorState = { suppressExpectedNavigationErrors: false, ignoreFailedFetchUntil: 0 };
    await inspectContractReadAccess(page, targetUrl, EXPECTATIONS, null, navigationErrorState);
    // Read via sessionStorage, not a page element: the loop's last action navigates to
    // `/operations`, which carries no switcher of its own, so the persisted persona is
    // the only thing left to check. The loop's own reset step only fires when `resetRole`
    // is passed; none was here, so this is the last role it actually activated --
    // `visitor`, the only one `readRestrictedViews` ever names. It never touched `admin`.
    const finalRole = await page.evaluate(() => sessionStorage.getItem('fixture-role'));
    assert.equal(finalRole, 'visitor');
  } finally {
    await browser.close();
    server.close();
  }
});


// The pure half of the absent-surface decision, which is where the silent skip lived.
test('an absent view surface is resolved as a refusal or a gap, never skipped', () => {
  const base = { role: 'visitor', viewId: 'operations', entity: 'Order' };
  // A surface that is present is not this function's business -- the caller goes on to
  // the record/empty-state checks.
  assert.equal(readAccessSurfaceOutcome({ ...base, surfacePresent: true, refused: false }), null);
  assert.equal(readAccessSurfaceOutcome({ ...base, surfacePresent: true, refused: true }), null);
  // No surface, but a refusal marker: the route was correctly refused. Positive evidence,
  // under a `verified` name so a consumer counting findings does not count a pass.
  assert.equal(
    readAccessSurfaceOutcome({ ...base, surfacePresent: false, refused: true }),
    'verified-read-refusal:visitor:operations',
  );
  // No surface and no refusal: a real gap, and the case the old `continue` swallowed.
  assert.equal(
    readAccessSurfaceOutcome({ ...base, surfacePresent: false, refused: false }),
    'read-access-unverifiable:visitor:operations:Order',
  );
});

// The same two shapes through a real browser and a real navigation, because the defect
// was not in the decision -- there was no decision -- but in what the loop did when the
// surface lookup came back empty.
test('a route-level refusal is evidenced, and a blank page is reported rather than skipped', async () => {
  const chromium = await chromiumOrNull();
  if (!chromium) return; // no browser installed here; the pure case above still ran
  for (const [page_, expected, unexpected] of [
    [ROUTE_DENIED_PAGE, 'verified-read-refusal:visitor:operations', 'read-access-unverifiable'],
    [BLANK_PAGE, 'read-access-unverifiable:visitor:operations:BookStayPetBooking', 'verified-read-refusal'],
  ]) {
    const server = await serveOnce({ '/': HOME_PAGE, '/operations': page_ });
    const browser = await chromium.launch();
    try {
      const { port } = server.address();
      const targetUrl = `http://127.0.0.1:${port}/`;
      const page = await browser.newPage();
      const navigationErrorState = { suppressExpectedNavigationErrors: false, ignoreFailedFetchUntil: 0 };
      const findings = await inspectContractReadAccess(page, targetUrl, EXPECTATIONS, null, navigationErrorState);
      assert.ok(findings.includes(expected),
        `expected ${expected} among ${JSON.stringify(findings)} -- a page with no `
        + '[data-view-id] must be resolved, not skipped');
      assert.ok(!findings.some(entry => entry.startsWith(unexpected)),
        `${unexpected} must not appear for this page: ${JSON.stringify(findings)}`);
    } finally {
      await browser.close();
      server.close();
    }
  }
});
