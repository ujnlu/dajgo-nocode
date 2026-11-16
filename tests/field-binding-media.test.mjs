import assert from 'node:assert/strict';
import { readFile } from 'node:fs/promises';
import test from 'node:test';

// Two gates over one field, pulling opposite ways.
//
// `unrenderedMediaGate` fails an entity whose records carry a photograph that no page of
// that entity renders: the fix it prints is `<img src={String(record.values.photo)} />`.
// The browser pass then asks whether every declared column is *bound*, and read a value
// as bound only when it had text. A photograph has none. So a menu page that rendered the
// dish photograph reported `menu-gallery did not bind declared field 菜品图片`, and the
// one edit that cleared it was printing the URL into the slot beside the picture. That is
// what shipped: three cards, each with the photograph and, underneath it, a labelled row
// reading `菜品图片  https://images.unsplash.com/photo-1547592180-...`.
//
// The same rule had a second cost with no photograph involved. A card title carrying the
// marker — `<h3 data-field-name="guestName">周女士</h3>` — satisfied "rendered" through
// the attribute and could never satisfy "bound", because an `h3` is not a `td`, a `dd` or
// an `output` and holds no nested `[data-field-value]`. A card already showing the guest's
// name at the top had to print `客人姓名 周女士` again below it, so every page converged
// on a label grid of every declared column with the identity repeated above it.
//
// The predicate runs inside `page.evaluate`, so it is read here as source, the way
// `declared-column-markers.test.mjs` reads the marker it asserts on. The behaviour was
// exercised against a real Chromium over the five shapes below before this was written.

const collector = await readFile(
  new URL('../packages/shared/scripts/browser-qa-collector.mjs', import.meta.url),
  'utf8',
);

const carriesValue = /const carriesValue = node => \{[\s\S]*?\n    \};/u.exec(collector)?.[0] ?? '';

test('a value is text, or a picture, and a picture is not only an <img>', () => {
  assert.notEqual(carriesValue, '', 'the predicate is still one readable block');
  assert.match(carriesValue, /textContent \|\| ''\)\.trim\(\)\.length > 0/u, 'text still counts');
  assert.match(collector, /const VALUE_MEDIA = 'img\[src\], picture, video\[src\], canvas, \[data-field-value\]';/u);
  // The three shapes `unrenderedMediaGate` accepts as rendering an image field. If that
  // gate learns a fourth, this one has to learn it in the same commit or the pair goes
  // back to disagreeing.
  assert.match(carriesValue, /paintsAnImage\(node\)/u, 'a background-image is a picture');
  assert.match(carriesValue, /querySelectorAll\(VALUE_MEDIA\)/u, 'a picture nested in the slot counts');
  assert.match(carriesValue, /node\.children\].some\(child => isVisible\(child\) && paintsAnImage\(child\)\)/u);
});

test('every slot that can hold a value asks the same question', () => {
  // th -> the cell under it, dt -> its dd, and the marked element itself. All three read
  // text only before this; a fourth spelling of "is there text here" is how they drifted.
  assert.match(collector, /return carriesValue\(recordRow\.children\[columnIndex\]\);/u, 'th → cell');
  assert.match(collector, /value\?\.matches\('dd'\) && carriesValue\(value\)/u, 'dt → dd');
  assert.match(collector, /\? carriesValue\(field\) \|\| field\.hasAttribute\('data-field-value'\)/u);
  assert.match(collector, /\(!isItsOwnLabel && carriesValue\(field\)\)/u, 'the marked element itself');
});

// The guard that keeps the gate from passing a page of headers over no data — and the
// reason it reads the contract's words rather than the element's. `tokens` is built from
// the element, so it always contains that element's own text: comparing against it made
// every marked element its own label and bound nothing at all.
test('an element whose whole text is the declared label is a header, not a value', () => {
  assert.match(
    collector,
    /const declaredFieldTokens = new Set\(\(currentDestination\.fieldTokens \?\? \[\]\)\.flat\(\)/u,
    'the label test reads the contract, not the element',
  );
  assert.match(collector, /const isItsOwnLabel = ownText\.length > 0 && declaredFieldTokens\.has\(ownText\);/u);
  assert.doesNotMatch(
    collector,
    /isItsOwnLabel = ownText\.length > 0 && tokens\.includes\(ownText\)/u,
    'comparing against the element\'s own tokens is always true',
  );
});

// The repair router hands the author the rule this file enforces. A rule that changes in
// one place and not the other is a run told to do the thing that just stopped working.
test('the repair guidance states the rule the collector now applies', async () => {
  const repair = await readFile(new URL('../packages/forge/scripts/repair.mjs', import.meta.url), 'utf8');
  const probe = /'field-binding': \{[\s\S]*?\n  \},/u.exec(repair)?.[0] ?? '';

  assert.match(probe, /did not bind declared field/u, 'still routed by the QA message');
  assert.match(probe, /A photograph counts/u);
  assert.match(probe, /never by printing its URL beside it/u);
  assert.match(probe, /own label — that is the header, not the value/u, 'and what still does not count');
});
