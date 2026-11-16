// The navigation row's collapse, run rather than read.
//
// Every other assertion about `ViewNav.tsx` in this repository is a regular expression
// over its source, because it is TSX and node:test has no toolchain to compile it. Two
// real defects lived exactly where that kind of check cannot look — one in which rows get
// measured, one in when the measurement is retaken — and both were arithmetic. Moving the
// arithmetic into `client/src/business/nav-fit.ts` (plain TypeScript, no React) is what
// lets this file call it. See that file's header for the two incidents.

import assert from 'node:assert/strict';
import test from 'node:test';

// Node strips types from `.ts` on its own from 22.18 / 23.6; below that the import throws
// rather than failing an assertion, so it is skipped with a reason instead of pretending.
const CAN_LOAD_TS = process.features.typescript === 'strip';
const nav = CAN_LOAD_TS
  ? await import('../packages/forge/templates/web-db-user/client/src/business/nav-fit.ts')
  : {};
const skip = CAN_LOAD_TS ? false : `node ${process.versions.node} cannot load .ts without a flag`;

const LARGE_NAVIGATION = 12;

// One row of `n` links at y=0, then `wrapped` more at y=36, then the toggle where asked.
const tops = (onRow, wrapped, toggle) => [
  ...Array.from({ length: onRow }, () => 0),
  ...Array.from({ length: wrapped }, () => 36),
  ...(toggle === undefined ? [] : [toggle]),
];

test('a row is measured at the count floor, not only above it', { skip }, () => {
  // The defect, stated as arithmetic. Measurement used to be gated on the same
  // `reachable.length > LARGE_NAVIGATION` that decides whether to collapse, so a contract
  // with exactly twelve destinations was never measured — and twelve is the count the
  // floor's own comment says it exists to catch. Twelve CJK labels at ~90-100px need
  // ~1,200px; the shipped header's nav slot is 636px. Six fit. The row wrapped.
  const fit = nav.fitFromTops(tops(6, 6), false);
  assert.equal(fit, 5, 'six links on the row, one slot back for the toggle that will appear');
  const { overflowing, cap } = nav.navOverflow(12, fit, LARGE_NAVIGATION);
  assert.equal(overflowing, true, 'twelve links that do not fit is an overflowing row');
  assert.equal(cap, 5, 'and it shows what fits, not twelve');
});

test('a row of twelve that fits gets no collapse and no chrome', { skip }, () => {
  // The other half, and the reason the fix is not simply `>=` on the floor. Lowering
  // LARGE_NAVIGATION to 11 catches the CJK row above and also puts a count line and a
  // "更多" toggle on every twelve-link English nav that was laying out perfectly well —
  // that version was written once in a previous session and reverted for it. Twelve short
  // labels on one row measure no wrap at all.
  assert.equal(nav.fitFromTops(tops(12, 0, 0), true), null, 'nothing wrapped, nothing to take away');
  const { overflowing, cap } = nav.navOverflow(12, null, LARGE_NAVIGATION);
  assert.equal(overflowing, false, 'a row that fits is not an overflowing row');
  assert.equal(cap, LARGE_NAVIGATION, 'and it shows all twelve');
});

// -------------------------------------------------------- the row that never wraps
//
// The consumer shell runs this component two ways, and only one of them was ever
// measured. From `lg` up the header nav wraps and `fitFromTops` reads where the children
// landed. Below `lg` the shell sets `flex-nowrap overflow-x-auto` on purpose -- wrapping
// a header that is too narrow is what turned 44% of a phone's first screen into
// navigation -- and nothing wraps there, so every `offsetTop` is 0, `fitFromTops` says
// "nothing to take away", and the row kept all twelve links and scrolled sideways.
//
// Reported from a delivered 18-View blog console at a sub-1024 width: a horizontal
// scrollbar under the header, and 「更多 6」 -- the one control that opens the other six
// -- parked off the right edge of it, reachable only by first dragging the row to find
// it. `fitFromWidths` is the same question asked of the only measurement a row that does
// not wrap has.

// 18 destinations at the widths a 4-character CJK label actually renders at, the row the
// header leaves for them, and the gap between them (`gap-x-4`).
const LABEL = 90;
const TOGGLE = 80;
const GAP = 16;
const SLOT = 636;

test('a row that does not wrap is measured by width instead of not at all', { skip }, () => {
  // What shipped: twelve links and the toggle in a 636px slot.
  const widths = [...Array.from({ length: 12 }, () => LABEL), TOGGLE];
  assert.equal(nav.fitFromTops(widths.map(() => 0), true), null,
    'offsetTop cannot see this row at all — every child is on the only line there is');

  const fit = nav.fitFromWidths(widths, GAP, SLOT, true);
  // 636 minus the toggle and its gap leaves 540 for links of 90+16: 5 fit, the 6th needs 636.
  assert.equal(fit, 5, 'five links and the control that opens the rest, inside the row');
  const { overflowing, cap } = nav.navOverflow(18, fit, LARGE_NAVIGATION);
  assert.equal(overflowing, true);
  assert.equal(cap, 5);
});

test('a row that fits is left alone whether or not it wraps', { skip }, () => {
  const widths = [...Array.from({ length: 4 }, () => LABEL), TOGGLE];
  assert.equal(nav.fitFromWidths(widths, GAP, SLOT, true), null, 'nothing to take away');
  // Exactly on the boundary is still a fit: 4*90 + 80 + 4*16 = 504.
  assert.equal(nav.fitFromWidths(widths, GAP, 504, true), null, 'a row filling its box has not overflowed');
  assert.equal(nav.fitFromWidths(widths, GAP, 503, true), 3, 'one pixel over is over');
});

test('the overflow control is not itself allowed to overflow', { skip }, () => {
  // The half that the delivered screenshot was: without reserving the toggle's own width
  // the measurement fits one more link and pushes 「更多 N」 out of the visible row.
  const links = Array.from({ length: 12 }, () => LABEL);
  assert.equal(nav.fitFromWidths([...links, TOGGLE], GAP, SLOT, true), 5);
  // The first pass runs before the toggle exists, so nothing is reserved and the answer
  // is wider. That is not a bug: rendering it is what makes the toggle appear, and the
  // pass after it appears narrows again. `fit` only ever decreases, so this terminates.
  assert.equal(nav.fitFromWidths(links, GAP, SLOT, false), 6);
  assert.ok(nav.fitFromWidths([...links, TOGGLE], GAP, SLOT, true) < nav.fitFromWidths(links, GAP, SLOT, false));
});

test('a width measurement never returns zero links, and never guesses', { skip }, () => {
  // One label wider than the whole row still leaves that label on it: a row showing
  // nothing but 「更多 18」 has stopped being a navigation.
  assert.equal(nav.fitFromWidths([500, 500], 0, 100, false), 1);
  assert.equal(nav.fitFromWidths([500, TOGGLE], GAP, 100, true), 1);
  // Nothing to say about a row of one, or about a box that has not been laid out yet --
  // `clientWidth` is 0 before layout and during `display: none`, and a 0 there would
  // otherwise collapse every navigation on the page to a single link.
  assert.equal(nav.fitFromWidths([LABEL], GAP, SLOT, false), null);
  assert.equal(nav.fitFromWidths([], GAP, SLOT, false), null);
  assert.equal(nav.fitFromWidths([LABEL, LABEL, TOGGLE], GAP, 0, true), null);
  assert.equal(nav.fitFromWidths([LABEL, LABEL, TOGGLE], GAP, Number.NaN, true), null);
});

test('a row with no gap is measured as a row with no gap', { skip }, () => {
  // `getComputedStyle(nav).columnGap` reads `normal` on a row that declares none, which
  // parses to NaN; ViewNav passes 0 in that case, and 0 has to mean 0 here.
  // Same four links, same box, and the gap is the whole difference: 100+100 fits 210,
  // 100+16+100 does not.
  assert.equal(nav.fitFromWidths([100, 100, 100, 100], 0, 210, false), 2);
  assert.equal(nav.fitFromWidths([100, 100, 100, 100], 16, 210, false), 1);
});

test('the toggle keeps a slot on the row it opens', { skip }, () => {
  // A "更多 12" sitting on the second line *is* a second line, so the toggle's own width
  // comes out of the link count. Which slot to give back depends on where it already is.
  assert.equal(nav.fitFromTops(tops(8, 4, 0), true), 8, 'toggle already on the row: no slot back');
  assert.equal(nav.fitFromTops(tops(8, 4, 36), true), 7, 'toggle pushed to row two: one slot back');
  assert.equal(nav.fitFromTops(tops(8, 4), false), 7, 'no toggle yet: reserve the slot it will need');
  // Returning a fit is what makes the toggle render, so "not rendered yet" and "rendered
  // on the next line" have to reserve alike or the row oscillates between them.
  assert.equal(nav.fitFromTops(tops(8, 4), false), nav.fitFromTops(tops(8, 4, 36), true));
});

test('measurement only ever narrows the row, and never below one link', { skip }, () => {
  // The count floor stays the ceiling: a measurement saying twenty fit does not put twenty
  // links in a row the floor capped at twelve.
  assert.equal(nav.navOverflow(30, 20, LARGE_NAVIGATION).cap, LARGE_NAVIGATION);
  assert.equal(nav.navOverflow(30, null, LARGE_NAVIGATION).cap, LARGE_NAVIGATION);
  assert.equal(nav.navOverflow(30, 4, LARGE_NAVIGATION).cap, 4);
  // A row so narrow every link wrapped still shows one, rather than showing a toggle and
  // nothing to toggle between.
  assert.equal(nav.fitFromTops(tops(1, 11), false), 1);
  assert.equal(nav.fitFromTops([0, 36, 36], false), 1);
  // Degenerate rows report "nothing to take away" rather than a fit of zero.
  assert.equal(nav.fitFromTops([], false), null);
  assert.equal(nav.fitFromTops([0], false), null);
  assert.equal(nav.fitFromTops([0, 0], true), null, 'one link and a toggle, both on the row');
});

test('a webfont that swaps in after layout retakes the measurement', { skip }, () => {
  // The second defect. The only re-measure trigger was a `ResizeObserver` on the
  // container, and a font swap changes how wide the *labels* are while the box it watches
  // stays exactly the same — so the row kept an answer measured on the fallback face. The
  // subscription is asserted by running it against a stand-in for `document.fonts`.
  const listeners = new Set();
  let resolveReady;
  const fonts = {
    ready: new Promise(resolve => { resolveReady = resolve; }),
    addEventListener: (type, fn) => { if (type === 'loadingdone') listeners.add(fn); },
    removeEventListener: (type, fn) => { if (type === 'loadingdone') listeners.delete(fn); },
  };
  let passes = 0;
  const release = nav.onFontsSettled(fonts, () => { passes += 1; });

  assert.equal(passes, 0, 'nothing is remeasured before any font has settled');
  resolveReady();
  return Promise.resolve().then(() => {}).then(() => {
    assert.equal(passes, 1, 'the fonts in flight at mount settle once');
    // A face referenced lazily starts loading after `ready` has already resolved, which is
    // the case `ready` alone cannot cover.
    for (const fn of listeners) fn();
    assert.equal(passes, 2, 'a later swap is a later measurement');
    for (const fn of listeners) fn();
    assert.equal(passes, 3);
    // And it stops when the row does, so an unmounted nav is not still measuring.
    release();
    assert.equal(listeners.size, 0, 'the listener is removed, not merely ignored');
    for (const fn of [...listeners]) fn();
    assert.equal(passes, 3);
  });
});

test('an unmounted row is not measured by a promise still in flight', { skip }, () => {
  // `ready` is a promise, so unsubscribing cannot cancel it — it can only make it a no-op.
  // Without that, a nav unmounted while its fonts were loading called `setFit` afterwards.
  let resolveReady;
  const fonts = { ready: new Promise(resolve => { resolveReady = resolve; }) };
  let passes = 0;
  const release = nav.onFontsSettled(fonts, () => { passes += 1; });
  release();
  resolveReady();
  return Promise.resolve().then(() => {}).then(() => {
    assert.equal(passes, 0, 'a settled font must not measure a row that is gone');
  });
});

test('a browser without a font set is measured once and not crashed', { skip }, () => {
  // `document.fonts` is absent in older Safari and in any non-DOM render path.
  const release = nav.onFontsSettled(undefined, () => { throw new Error('must not fire'); });
  assert.equal(typeof release, 'function');
  release();
});

// ---------------------------------------------------------------- the effect lifecycle
//
// The third defect in this hook was not arithmetic, which is why it survived a font-swap
// A/B and three viewports of screenshots: the row it produced was *correct*. It simply
// never stopped producing it. `onFontsSettled` was called from a `useLayoutEffect` with no
// dependency array, so every render re-subscribed, and `document.fonts.ready` is a promise
// that stays resolved -- each new subscriber is told "settled" on the next microtask
// whether or not a face swapped. Told, reset, render, re-subscribe, told again. The
// delivered page read `offsetTop` about 5,900 times a second, indefinitely.
//
// React is not importable here (no DOM), so the semantics that matter are modelled: render,
// then run each effect whose dependencies changed after cleaning up its previous run, and
// render again while a state update is pending. The subscription under test is the real
// `onFontsSettled`. What separates the two arms is only where it is called from.
function mount(component, { budget = 200 } = {}) {
  const slots = [];
  let renders = 0;
  let dirty = true;
  const setState = () => { dirty = true; };
  // Renders until nothing more is pending, then lets pending microtasks land and looks
  // again -- a chain driven by `.then` needs both. Settled means reaching a turn with no
  // work left to do; a chain that produces one more render every turn never gets there.
  async function flush({ ticks = 30 } = {}) {
    const before = renders;
    for (let tick = 0; tick < ticks; tick += 1) {
      if (!dirty) return { renders: renders - before, settled: true };
      while (dirty) {
        if (renders - before >= budget) return { renders: renders - before, settled: false };
        dirty = false;
        renders += 1;
        let cursor = 0;
        const registered = [];
        component({ effect: (fn, deps) => { registered.push({ slot: cursor, fn, deps }); cursor += 1; }, setState });
        for (const { slot: index, fn, deps } of registered) {
          const slot = (slots[index] ??= { first: true, deps: undefined, cleanup: undefined });
          const changed = slot.first || deps === undefined || slot.deps === undefined
            || deps.length !== slot.deps.length || deps.some((dep, i) => !Object.is(dep, slot.deps[i]));
          if (!changed) continue;
          slot.cleanup?.();
          slot.first = false;
          slot.deps = deps;
          slot.cleanup = fn() ?? undefined;
        }
      }
      // Let `Promise.resolve(fonts.ready).then(...)` land before calling it settled.
      await Promise.resolve();
      await Promise.resolve();
    }
    return { renders: renders - before, settled: false };
  }
  return { flush, unmount: () => { for (const slot of slots) slot.cleanup?.(); } };
}

// Fonts that have already finished, which is the state of every page that has been open
// for more than a moment -- and the state in which the chain ran.
function settledFonts() {
  const listeners = new Set();
  return {
    ready: Promise.resolve(),
    addEventListener: (type, fn) => { if (type === 'loadingdone') listeners.add(fn); },
    removeEventListener: (type, fn) => { if (type === 'loadingdone') listeners.delete(fn); },
    swap: () => { for (const fn of [...listeners]) fn(); },
    get subscribers() { return listeners.size; },
  };
}

test('a re-measure is bought by a font event, never by a render', { skip }, async () => {
  // The wiring that shipped: subscribed from the effect that has no dependency array,
  // because that effect must re-run to re-measure. Each render buys a fresh "settled".
  const perRender = settledFonts();
  const chained = await mount(({ effect, setState }) => {
    effect(() => nav.onFontsSettled(perRender, setState));
  }).flush();
  assert.equal(chained.settled, false,
    'subscribing per render must be shown to never reach a fixed point');
  assert.ok(chained.renders >= 20, `the chain stopped on its own after ${chained.renders} renders`);

  // The wiring that ships now: mounted once, so a render subscribes to nothing.
  const mounted = settledFonts();
  const row = mount(({ effect, setState }) => {
    effect(() => nav.onFontsSettled(mounted, setState), []);
  });
  const stable = await row.flush();
  assert.equal(stable.settled, true, 'a mount-once subscription must reach a fixed point');
  // One render to mount, one for the settle that mount learned about. Nothing further.
  assert.equal(stable.renders, 2, `the row settled after ${stable.renders} renders`);
  assert.equal(mounted.subscribers, 1, 'exactly one live subscriber, however many renders ran');
  row.unmount();
});

test('a face that swaps after the row settled still retakes the measurement', { skip }, async () => {
  // The half that must survive the fix. Cutting the chain by never listening would also
  // pass the test above, and would restore the original defect: the row measured in the
  // fallback face and never remeasured in the real one.
  const fonts = settledFonts();
  let measured = 0;
  const row = mount(({ effect, setState }) => {
    measured += 1;
    effect(() => nav.onFontsSettled(fonts, setState), []);
  });
  assert.equal((await row.flush()).settled, true);
  const afterMount = measured;

  fonts.swap();
  const swapped = await row.flush();
  assert.equal(swapped.settled, true, 'a swap must not restart the chain either');
  assert.equal(measured - afterMount, 1,
    'a loadingdone after the row settled retakes the measurement once, not once per render');

  // And the row keeps listening: a second swap is heard too.
  fonts.swap();
  assert.equal((await row.flush()).settled, true);
  assert.equal(measured - afterMount, 2, 'the subscription survives the render it caused');

  row.unmount();
  assert.equal(fonts.subscribers, 0, 'unmounting releases the listener');
});

// The count line's sentence, run rather than read.
//
// Traced from a delivered Turkish dealer console: a 17-destination sidebar carrying
// `17 işlevden 17 tanesi gösteriliyor` — *showing 17 of 17* — over a list that hid
// nothing and offered no toggle to open, because the shell passes `collapse={false}`
// and a column that scrolls never collapses. A ratio is the wrong sentence when both
// of its numbers are the same one, and it cost a line of a narrow rail to say so.
//
// This is the exact class of defect the source-grep tests over `ViewNav.tsx` cannot
// reach: every one of them passed, because the ratio was spelled correctly. Only
// running it over the two numbers shows it.
const TR = { countTemplate: '{total} işlevden {visible} tanesi gösteriliyor', showAll: 'Tüm işlevler' };

test('a navigation hiding nothing states its size instead of claiming a ratio', { skip }, () => {
  assert.equal(nav.navCountText(17, 17, TR, false), 'Tüm işlevler (17)',
    'the delivered case: 17 of 17 becomes a total, in the product\'s own reviewed words');
  assert.doesNotMatch(nav.navCountText(17, 17, TR, false), /17[\s\S]*17/u,
    'and the number appears once — two of the same number is the sentence that was wrong');
});

test('a navigation that really is hiding some of itself keeps the ratio', { skip }, () => {
  // The half that must survive. Returning the total unconditionally would also pass the
  // test above and would delete the count line's whole reason to exist: a reader who can
  // see 12 of 17 needs to be told there are 17, and that is what the template is for.
  assert.equal(nav.navCountText(17, 12, TR, false), '17 işlevden 12 tanesi gösteriliyor');
  // A typed query is the same shape and the case that makes it obvious: `shown` is what
  // survived the filter, both numbers are real, and the ratio is the answer being asked for.
  assert.equal(nav.navCountText(17, 3, TR, false), '17 işlevden 3 tanesi gösteriliyor');
});

test('the two branches that skipped the ratio take it when something really is hidden', { skip }, () => {
  // 「搜索结果只剩一项时，界面仍显示"共30个页面"」 — an acceptance review of a delivered
  // 智慧养老 console. These two branches were called "never wrong" when the ratio was fixed
  // for the other nine locales, and that was read off the collapse case only: a rail that
  // hides nothing does state a total. A typed query is the same function and the other
  // half of it, and 30 was a lie about a list with one row in it.
  assert.equal(nav.navCountText(17, 17, TR, true), '共 17 个页面', 'nothing hidden: still a total');
  assert.equal(nav.navCountText(17, 3, TR, true), '共 17 个页面，显示 3 个', 'filtered: both numbers');
  assert.equal(nav.navCountText(17, 17, null, false), '17 destinations', 'and the untranslated fallback');
  assert.equal(nav.navCountText(17, 3, null, false), '3 of 17 destinations');
  // The total stays legible in the element browser QA reads it out of --
  // `navigationCountProjectionFailure` asks only that `countText` contain the number.
  assert.match(nav.navCountText(17, 3, TR, true), /17/u);
});

test('the total form composes reviewed copy rather than inventing a sentence', { skip }, () => {
  // `showAll` is `SHELL_CHROME_COPY`'s own reviewed wording and `ViewNav` already writes
  // it beside a parenthesised number on the toggle. A total built any other way would be
  // nine guessed translations, which the note above `NAV_COPY` exists to forbid.
  for (const copy of [
    { countTemplate: 'عرض {visible} من {total} وظيفة', showAll: 'كل الوظائف' },
    { countTemplate: '{visible} von {total} Funktionen', showAll: 'Alle Funktionen' },
    { countTemplate: '{total} 件中 {visible} 件を表示', showAll: 'すべての機能' },
  ]) {
    assert.equal(nav.navCountText(20, 20, copy, false), `${copy.showAll} (20)`,
      'every locale takes the same shape, out of words it already had');
  }
});

test('a wrapping row under the count floor still gets its toggle', { skip }, () => {
  // The hole a floor at twelve still left. Eight labels of `稽核與報表` length need roughly
  // 760px and the shipped header's nav slot is 636px, so eight wraps exactly as twelve
  // does -- and `reachable.length >= LARGE_NAVIGATION` never asked, so nothing collapsed
  // and the header shipped two rows. A count gate leaves this hole at every threshold,
  // which is why the component now has none: the measurement runs, and its answer decides.
  const fit = nav.fitFromTops(tops(6, 2), false);
  assert.equal(fit, 5, 'six landed on the row, one slot back for the toggle that follows');

  const { overflowing, cap } = nav.navOverflow(8, fit, LARGE_NAVIGATION);
  assert.equal(overflowing, true, 'eight links that wrapped is an overflowing row at eight');
  assert.equal(cap, 5, 'and the row carries what it measured, not the floor');

  // The count alone would still say no, which is the whole point: the measurement is the
  // only term that can see this row, so removing it from the expression restores the bug.
  assert.equal(nav.navOverflow(8, null, LARGE_NAVIGATION).overflowing, false,
    'unmeasured, an eight-link row reads as fine -- exactly the state that shipped');
});

test('a short row that fits is untouched now that every row is measured', { skip }, () => {
  // The cost side of removing the gate. Measuring every row would be a regression if a row
  // that fits could come back with a number, because `overflowing` and the count line both
  // hang off that. It cannot: both measurements answer `null` when nothing overflowed.
  assert.equal(nav.fitFromTops(tops(5, 0), false), null, 'no wrap, no answer');
  assert.equal(nav.fitFromWidths([80, 80, 80], 8, 400, false), null, 'fits in its box, no answer');

  for (const total of [3, 5, 8, 12]) {
    const { overflowing } = nav.navOverflow(total, null, LARGE_NAVIGATION);
    assert.equal(overflowing, false, `${total} links that fit must get no chrome at all`);
  }
});
