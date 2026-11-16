import assert from 'node:assert/strict';
import { existsSync } from 'node:fs';
import path from 'node:path';
import test from 'node:test';
import { fileURLToPath } from 'node:url';

import {
  ALL_NAVIGATION_TOGGLE_SELECTOR,
  NAVIGATION_TOGGLE_SELECTOR,
  navigationTogglePresses,
  pressNavigationToggles,
  unreachableNavigationFailure,
} from '../packages/shared/scripts/browser-qa-collector.mjs';

const here = path.dirname(fileURLToPath(import.meta.url));

// Every navigation-opening call site took `.first()`. `explain`'s `nav-control` topic
// documented that as the contract and told the author to `rg` the marker and count the
// matches by hand -- a check that knows exactly what to count and does not count it.
//
// The count is not the interesting part. `.first()` reaches the wrong element two ways:
// a responsive shell whose phone control sits earlier in the DOM than its desktop one
// leaves `.first()` resolved to whichever is `display:none` at this viewport, so nothing
// is clicked and every destination behind the menu reports `has no reachable navigation
// control` on a product a person navigates fine; and a marker that landed on a real link
// gets pressed, navigates the page away, and the rest of the pass runs from the wrong
// page. Enumerating fixes the first. Returning to the entry URL after a press that
// navigated is what keeps it from making the second worse.

test('an invisible marker is not a press, and DOM order is kept', () => {
  assert.deepEqual(
    navigationTogglePresses([
      { visible: false, expanded: null },
      { visible: true, expanded: null },
      { visible: true, expanded: null },
    ]),
    [1, 2],
    'the hidden phone control at index 0 is exactly the element .first() used to resolve to',
  );
  assert.deepEqual(navigationTogglePresses([]), []);
});

// The reachability audit carried no `aria-expanded` guard at all -- the two other call
// sites did. A menu already open got shut by the audit that needed it open.
test('a control already reporting itself open is not pressed shut', () => {
  assert.deepEqual(
    navigationTogglePresses([
      { visible: true, expanded: 'true' },
      { visible: true, expanded: 'false' },
    ]),
    [1],
  );
  assert.deepEqual(navigationTogglePresses([{ visible: true, expanded: true }]), []);
});

// The old message told the author to add a marker. Read by someone who already has
// three of them it is not merely unhelpful, it sends them looking for something that is
// already there. Which cause applies is knowable at the point the message is written.
test('the failure says which of the three causes it is', () => {
  const none = unreachableNavigationFailure({
    viewId: 'orders', markers: 0, pressed: 0, navigatedAway: false,
  });
  assert.match(none, /put data-navigation-toggle="true" on the control that opens it/u,
    'with no marker in the DOM the original advice is the right advice');

  const pressed = unreachableNavigationFailure({
    viewId: 'orders', markers: 3, pressed: 2, navigatedAway: false,
  });
  assert.match(pressed, /3 elements carry data-navigation-toggle="true"/u);
  assert.match(pressed, /pressed 2 of them/u);
  assert.doesNotMatch(pressed, /put data-navigation-toggle="true" on the control that opens it/u,
    'telling someone with three markers to add one is how an incident lost its time');

  const link = unreachableNavigationFailure({
    viewId: 'orders', markers: 2, pressed: 1, navigatedAway: true,
  });
  assert.match(link, /navigated the whole page away/u);
  assert.match(link, /on a link rather than on a menu control/u);

  assert.match(
    unreachableNavigationFailure({ viewId: 'orders', markers: 1, pressed: 1, navigatedAway: false }),
    /1 element carries/u,
    'one marker is singular; the message is read by a person',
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

// One page, two markers, the first one `display:none` -- the responsive shell above,
// reduced. `orders` lives inside the menu the second control opens.
const HIDDEN_FIRST_MARKER = `<!doctype html><html><body>
  <button data-navigation-toggle="true" style="display:none">phone menu</button>
  <button data-navigation-toggle="true" id="real" onclick="menu.hidden = !menu.hidden">menu</button>
  <nav id="menu" hidden><a data-view-target="orders" href="#orders">Orders</a></nav>
</body></html>`;

// The trap the enumeration had to not make worse: the first marker is really a link.
const MARKER_ON_A_LINK = `<!doctype html><html><body>
  <a data-navigation-toggle="true" href="/elsewhere">back to menu</a>
  <button data-navigation-toggle="true" onclick="menu.hidden = !menu.hidden">menu</button>
  <nav id="menu" hidden><a data-view-target="orders" href="#orders">Orders</a></nav>
</body></html>`;

async function withPage(html, body) {
  const chromium = await chromiumOrNull();
  if (!chromium) return 'no-chromium';
  const browser = await chromium.launch();
  try {
    const page = await browser.newPage();
    await page.route('**/entry', route => route.fulfill({ contentType: 'text/html', body: html }));
    await page.route('**/elsewhere', route => route.fulfill({
      contentType: 'text/html', body: '<!doctype html><html><body>somewhere else</body></html>',
    }));
    await page.goto('http://localhost/entry');
    return await body(page);
  } finally {
    await browser.close();
  }
}

const reached = page => async () => {
  const target = page.locator('[data-view-target="orders"]').first();
  return await target.count() > 0 && await target.isVisible();
};

test('a hidden first marker: .first() presses nothing, enumeration reaches the destination', async () => {
  const outcome = await withPage(HIDDEN_FIRST_MARKER, async page => {
    // Arm A, the replaced code, written out rather than described. If this arm ever
    // reaches the destination the fix is answering a problem that does not exist.
    const first = page.locator(NAVIGATION_TOGGLE_SELECTOR).first();
    const firstVisible = await first.count() > 0 && await first.isVisible();
    if (firstVisible) await first.click();
    const baselineReached = await reached(page)();

    // Arm B, on the same page in the same state -- the click above did not happen.
    const press = await pressNavigationToggles(page, NAVIGATION_TOGGLE_SELECTOR, {
      entryUrl: 'http://localhost/entry', satisfied: reached(page),
    });
    return { firstVisible, baselineReached, press, fixedReached: await reached(page)() };
  });
  if (outcome === 'no-chromium') {
    console.log('SKIPPED: no chromium under packages/shared/node_modules/playwright-core');
    return;
  }
  assert.equal(outcome.firstVisible, false, 'the arms differ because .first() resolves to the hidden control');
  assert.equal(outcome.baselineReached, false, 'the replaced code leaves orders unreachable');
  assert.equal(outcome.press.markers, 2, 'both markers were seen');
  assert.equal(outcome.press.pressed, 1, 'the hidden one is skipped, the visible one is pressed');
  assert.equal(outcome.press.satisfied, true);
  assert.equal(outcome.fixedReached, true, 'and orders is reachable');
});

test('a marker on a link costs one press and the entry URL, not the rest of the pass', async () => {
  const outcome = await withPage(MARKER_ON_A_LINK, async page => {
    const press = await pressNavigationToggles(page, NAVIGATION_TOGGLE_SELECTOR, {
      entryUrl: 'http://localhost/entry', satisfied: reached(page),
    });
    return { press, url: page.url(), fixedReached: await reached(page)() };
  });
  if (outcome === 'no-chromium') {
    console.log('SKIPPED: no chromium under packages/shared/node_modules/playwright-core');
    return;
  }
  assert.equal(outcome.press.navigatedAway, true, 'the mismarked link is detected, not silently absorbed');
  assert.equal(outcome.press.pressed, 2);
  assert.equal(outcome.url, 'http://localhost/entry', 'the pass continues from the page it was auditing');
  assert.equal(outcome.fixedReached, true, 'and the real toggle behind the trap still gets its turn');
});

test('without an entry URL to return to, a press that navigates ends the loop', async () => {
  const outcome = await withPage(MARKER_ON_A_LINK, async page => {
    const press = await pressNavigationToggles(page, NAVIGATION_TOGGLE_SELECTOR, {
      satisfied: reached(page),
    });
    return { press, url: page.url() };
  });
  if (outcome === 'no-chromium') {
    console.log('SKIPPED: no chromium under packages/shared/node_modules/playwright-core');
    return;
  }
  assert.equal(outcome.press.pressed, 1, 'pressing on from a page the caller never asked for is worse than stopping');
  assert.equal(outcome.press.navigatedAway, true);
});

// A product with one correctly marked, correctly wired toggle must not pay for any of
// this: the pass asks the caller's own question between presses and stops at the first
// yes. Seventy destinations times an extra click each is the cost of getting this wrong.
test('one working toggle still costs exactly one press', async () => {
  const html = `<!doctype html><html><body>
    <button data-navigation-toggle="true" onclick="menu.hidden = !menu.hidden">menu</button>
    <button data-navigation-toggle="true" id="second">other</button>
    <nav id="menu" hidden><a data-view-target="orders" href="#orders">Orders</a></nav>
  </body></html>`;
  const outcome = await withPage(html, async page => {
    const press = await pressNavigationToggles(page, NAVIGATION_TOGGLE_SELECTOR, {
      entryUrl: 'http://localhost/entry', satisfied: reached(page),
    });
    return press;
  });
  if (outcome === 'no-chromium') {
    console.log('SKIPPED: no chromium under packages/shared/node_modules/playwright-core');
    return;
  }
  assert.equal(outcome.markers, 2);
  assert.equal(outcome.pressed, 1, 'the second control is never reached because the first answered');
  assert.equal(outcome.satisfied, true);
});

test('the two markers stay two distinct selectors', () => {
  assert.equal(NAVIGATION_TOGGLE_SELECTOR, '[data-navigation-toggle="true"]');
  assert.equal(ALL_NAVIGATION_TOGGLE_SELECTOR, '[data-all-navigation-toggle="true"]');
});
