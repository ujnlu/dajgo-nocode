// `business-content-wraps-per-character` counts lines of text, not the height of the
// box the text sits in.
//
// The check exists for a real failure: a heading squeezed into a column so narrow that
// each character lands on its own line. It decided that from `rect.height /
// lineHeight >= 3`, which is the height of a *box*, and a box is not a paragraph. A
// `dt` in a definition list is a grid row item -- it stretches to whatever its own `dd`
// needs -- so a label beside an 80px thumbnail is an 80px box holding one 19px line.
// Measured on a generated coffee roastery at 1440x900, on both Views this failed:
//
//     dt 主图    box 56x80  ->  text line boxes [28x19]     one line
//     dt 细节图  box 56x80  ->  text line boxes [42x19]     one line
//     dt 封面图  box 56x80  ->  text line boxes [42x19]     one line
//
// 80/19 = 4.2, comfortably over the 3.0 threshold, so every ToC detail View with an
// image field reported the finding for a label that wrapped nowhere. That is the
// expensive kind of false positive: it fails a run for something the page is not doing
// and buries the findings that are real.
//
// A `Range` over the element's contents yields one rect per rendered line fragment, so
// counting its distinct tops counts lines. It is an *additional* condition rather than
// a replacement -- the height ratio is a cheap pre-filter and the case the check was
// built for still satisfies both.
//
// The predicate is lifted out of the collector's `page.evaluate` source and run against
// mock elements, the same way browser-qa-selector-aria-current.test.mjs does: the thing
// under test is a pure function of the geometry a browser reports, and mocking that
// geometry is how the two cases below can be stated exactly rather than approximated by
// building a page and hoping it lays out the way the comment says it did.
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import path from 'node:path';
import test from 'node:test';
import { fileURLToPath } from 'node:url';

const REPO = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..');
const COLLECTOR = path.join(REPO, 'packages/shared/scripts/browser-qa-collector.mjs');

function verticalizedPredicate() {
  const source = readFileSync(COLLECTOR, 'utf8');
  const match = /const verticalizedTextBlockCount = [\s\S]*?\.filter\((candidate => \{[\s\S]*?\n {6}\})\)\.length;/u
    .exec(source);
  assert.ok(match, 'the verticalized-text filter is still one readable callback');
  // eslint-disable-next-line no-new-func -- the callback reads only geometry off
  // `candidate` and `window`, both supplied below; this runs it exactly as the
  // browser-context page.evaluate() call does.
  return new Function('window', `return (${match[1]});`)({
    getComputedStyle: candidate => candidate.__style,
  });
}

// `lineRects` are the rects a Range reports over the element's contents -- one per
// rendered line fragment. Inline siblings on the same line share a top, which is why
// the predicate rounds and de-duplicates rather than counting rects.
function mockCandidate({ text, width, height, lineHeight, fontSize = 16, lineRects }) {
  return {
    textContent: text,
    __style: { lineHeight: `${lineHeight}px`, fontSize: `${fontSize}px` },
    getBoundingClientRect: () => ({ width, height }),
    ownerDocument: {
      createRange: () => ({
        selectNodeContents() {},
        getClientRects: () => lineRects,
        detach() {},
      }),
    },
  };
}

test('a label stretched by its own sibling is not a per-character wrap', () => {
  const predicate = verticalizedPredicate();
  // The three measured `dt` labels, verbatim. Each is a 56x80 box -- 4.2 line-heights
  // tall, so the old height ratio said "wrapped" -- holding a single 19px line.
  for (const [text, lineWidth] of [['主图', 28], ['细节图', 42], ['封面图', 42]]) {
    const candidate = mockCandidate({
      text,
      width: 56,
      height: 80,
      lineHeight: 19,
      lineRects: [{ top: 28, width: lineWidth, height: 19 }],
    });
    assert.equal(80 / 19 >= 3, true, 'the box ratio alone still reads as wrapped');
    assert.equal(predicate(candidate), false, `dt ${text} wraps nowhere`);
  }
});

test('a heading broken one character per line is still caught', () => {
  const predicate = verticalizedPredicate();
  // A nav's own overflow toggle reading 「更多 1」, forced into a 24px column: three
  // characters, three line boxes, one under the other. This is the shape the check was
  // built for and the one the fix must not trade away.
  const candidate = mockCandidate({
    text: '更多 1',
    width: 24,
    height: 72,
    lineHeight: 24,
    lineRects: [
      { top: 0, width: 24, height: 24 },
      { top: 24, width: 24, height: 24 },
      { top: 48, width: 12, height: 24 },
    ],
  });
  assert.equal(predicate(candidate), true);
});

test('inline fragments sharing a line count as one line', () => {
  const predicate = verticalizedPredicate();
  // A heading holding an icon and a `<span>` renders several rects on one line. Counting
  // rects rather than distinct tops would call that three lines and reintroduce the
  // false positive by a different route.
  const candidate = mockCandidate({
    text: '库存预警',
    width: 96,
    height: 80,
    lineHeight: 20,
    lineRects: [
      { top: 30, width: 16, height: 20 },
      { top: 30, width: 40, height: 20 },
      { top: 30, width: 24, height: 20 },
    ],
  });
  assert.equal(predicate(candidate), false);
});

test('zero-area rects are not lines', () => {
  const predicate = verticalizedPredicate();
  // An empty inline child reports a rect with no area at its own top. Counting it would
  // let a two-line label reach the three-line threshold.
  const candidate = mockCandidate({
    text: '出库单号',
    width: 40,
    height: 80,
    lineHeight: 20,
    lineRects: [
      { top: 0, width: 40, height: 20 },
      { top: 20, width: 30, height: 20 },
      { top: 40, width: 0, height: 0 },
    ],
  });
  assert.equal(predicate(candidate), false);
});
