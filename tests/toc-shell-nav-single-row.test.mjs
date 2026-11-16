// The consumer shell's navigation is one row that scrolls, not a block that wraps.
//
// `ViewNav`'s only collapse is a count: past `LARGE_NAVIGATION = 12` it shows twelve
// links and hides the rest behind 「更多 N」. Its own comment says that floor "is
// calibrated on count alone and not a guarantee at any given count -- verify the
// rendered result at the product's real width", and a generated coffee roastery with 18
// Views is where it stops holding. Measured, before this:
//
//              header height   nav rows   first business surface
//     390          372px          6            y=1387
//     768          316px          6            y=1144
//
// 44% of a phone's first screen was navigation. At 768 the nav had 252px of row for
// 1,202px of links, because the shell's `sm:flex-1` pulls it onto the brand's line from
// 640px up. Wrapping is what turns a row that is too narrow into a block that is too
// tall, so below `lg` it stops wrapping and scrolls: 372->132 and 316->76, with every
// destination still rendered and reachable.
//
// The two assertions below are the two halves that were separately easy to get wrong,
// and the second one is why this file exists rather than a comment:
//
//   * An arm that kept `sm:justify-end` measured *better* -- `scrollWidth` 252 against
//     a 252px box, i.e. no overflow at all -- and was broken. A flex row justified to
//     the end pushes its overflow past the *start* edge, where no scroll position can
//     reach it; the screenshot showed a nav beginning at its tenth destination and the
//     number that said so said the opposite. Below `lg` the row must justify to the
//     start, or "it fits" and "you cannot see it" produce the same measurement.
//   * Without `shrink-0` on the links a flex row fits by squeezing its children instead
//     of scrolling, which is the per-character wrap this repo already has a gate for.
//
// A source-shape test because the thing being pinned is a Tailwind class list on a
// scaffolded shell: `render-app.mjs` writes it into a generated app, so there is no
// module to import and no DOM here to measure. The measurements above came from the
// live preview and belong in the run's evidence, not in a unit test.
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import path from 'node:path';
import test from 'node:test';
import { fileURLToPath } from 'node:url';

const REPO = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..');
const RENDER_APP = path.join(REPO, 'packages/nocode/scripts/render-app.mjs');

function tocShellNavClass() {
  const source = readFileSync(RENDER_APP, 'utf8');
  // The ToC shell's own `<ViewNav>`; the ToB shell renders `SidebarNav` instead, so a
  // single match is the correct expectation and a second one means the shells were
  // restructured under this test.
  const matches = [...source.matchAll(/<ViewNav(?:\$\{plane \?[^\n]*?\})? className="([^"]*)"/gu)].map(match => match[1]);
  assert.equal(matches.length, 1, `expected one ViewNav in the ToC shell, found ${matches.length}`);
  return matches[0];
}

// Tailwind's unprefixed utilities apply from 0 up; a `lg:` one applies from 1024. So
// "below lg" is what the bare classes say, whatever the `lg:` ones restore above it.
const belowLg = className =>
  className.split(/\s+/u).filter(part => part !== '' && !/^[a-z]+:/u.test(part));

test('the consumer nav does not wrap below lg', () => {
  const classes = belowLg(tocShellNavClass());
  assert.ok(classes.includes('flex-nowrap'), `no flex-nowrap: ${classes.join(' ')}`);
  assert.ok(!classes.includes('flex-wrap'), 'the nav still wraps at phone width');
});

test('what overflows the consumer nav can be scrolled to', () => {
  const className = tocShellNavClass();
  const classes = belowLg(className);
  assert.ok(classes.includes('overflow-x-auto'), 'the overflowing row cannot be scrolled');
  // The arm that measured better and was broken. `justify-end` below `lg` -- bare or at
  // any breakpoint under 1024 -- sends the overflow off the start edge.
  assert.ok(
    classes.includes('justify-start'),
    `the nav must justify to the start below lg: ${classes.join(' ')}`,
  );
  for (const part of className.split(/\s+/u)) {
    const [prefix, utility] = part.includes(':') ? part.split(':') : ['', part];
    if (utility === 'justify-end') {
      assert.equal(prefix, 'lg', `justify-end below lg hides the overflow: ${part}`);
    }
  }
  // Children that shrink make the row fit by squeezing labels rather than scrolling.
  assert.match(className, /\[&>\*\]:shrink-0/u, 'the nav links can still be squeezed');
});

test('the consumer shell adds no second navigation toggle', () => {
  // One toggle per page, which is the rule; "the shell emits none" is a proxy that holds
  // for exactly one of the two shells. The ToC header renders `<ViewNav />` with its own
  // collapse on, so that page already has a toggle and a second one is the mobile
  // nav-control stall this repository has already paid for.
  //
  // The ToB sidebar is the other case: `SidebarNav` passes `collapse={false}`, so `ViewNav`
  // renders none there — measured in a browser, zero markers on a ToB page — and the
  // destination column stood above the content as a 365px band on a 375px screen because
  // nothing could close it. That shell owns the page's only toggle.
  const source = readFileSync(RENDER_APP, 'utf8');
  const emittedIn = region => [...region.matchAll(/(.?)data-navigation-toggle=/gu)]
    .filter(match => match[1] !== '`' && match[1] !== '[').length;
  const toc = source.slice(source.indexOf('function tocShell'), source.indexOf('function tobShell'));
  const tob = source.slice(source.indexOf('function tobShell'), source.indexOf('function appTsx'));
  assert.equal(emittedIn(toc), 0, 'the consumer shell emits its own navigation toggle beside ViewNav\'s');
  assert.equal(emittedIn(tob), 1, 'the operator shell owns the one toggle its sidebar has');
});
