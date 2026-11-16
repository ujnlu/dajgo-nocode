// Every record a consumer landing page draws says which record it is.
//
// `ToCLandingView` renders five different shapes of record row -- a product card, a
// panel, a `<details>` accordion, a `<figure>` quote, a price `<li>` -- and each one
// bound its fields with `data-field-value` but carried no identity marker on the row
// itself. Nothing in the page looked wrong; everything that reads the page from outside
// disagreed. Measured on a generated coffee roastery at 1440x900:
//
//   three product cards visible, the last ending at y=811 inside the 900px fold
//   document.querySelectorAll('[data-record-id]').length  ->  0
//
// `data-record-id` is the first entry in forge's `FOLD_WORK_SELECTOR`, so the front
// door of the product reported `no business surface` to browser QA, to bench/shots.mjs
// and to the rubric's visual dimension, all three at all three widths, for a page whose
// screenshot shows its catalogue. It is also what the domain-signature and record-count
// probes count, so the same absence made a populated landing indistinguishable from an
// empty one.
//
// The coupling this pins is `key={record.id}` <-> `data-record-id={record.id}`: React
// needs the first on exactly the roots that repeat per record, which makes it the
// honest way to ask "is this the root of one record" without restating the list of
// shapes here and letting the two drift. A sixth shape added later gets the same
// question asked of it for free.
//
// The bare attribute rather than `recordEntryProps()`: that helper also sets
// `data-action="select"`, which claims the row opens that record for editing. A landing
// teaser is not an edit entry -- the update probe would click it and wait for a form
// that is not coming -- so the row says which record it is and nothing more.
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import path from 'node:path';
import test from 'node:test';
import { fileURLToPath } from 'node:url';

const REPO = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..');
const LANDING = path.join(
  REPO,
  'packages/nocode/template-fragment/structures/toc-landing-view.tsx',
);

// The opening tag each `key={record.id}` sits in: from the `<` that starts it to the
// `>` that ends it. Attribute values here are JSX braces or quoted strings, neither of
// which contains a bare `>`, so scanning back to `<` and forward to `>` is exact.
function recordRootTags(source) {
  return [...source.matchAll(/key=\{record\.id\}/gu)].map(match => {
    const open = source.lastIndexOf('<', match.index);
    const close = source.indexOf('>', match.index);
    return source.slice(open, close + 1);
  });
}

test('every per-record root on the landing page carries data-record-id', () => {
  const source = readFileSync(LANDING, 'utf8');
  const roots = recordRootTags(source);
  // Not a vacuous pass: the five shapes measured above must still be there. A drop
  // below five means a section was removed or its loop was restructured, and either
  // way this test stopped covering what it claims to cover.
  assert.ok(roots.length >= 5, `expected the five record shapes, found ${roots.length}`);
  for (const tag of roots) {
    assert.match(
      tag,
      /data-record-id=\{record\.id\}/u,
      `a record root with no identity marker: ${tag.slice(0, 120)}`,
    );
  }
});

test('the landing teasers are not marked as edit entries', () => {
  // `data-action="select"` is `UPDATE_ENTRY_SELECTOR`'s first entry. Putting it on a
  // marketing card sends the update probe to click a teaser and wait for a form.
  const source = readFileSync(LANDING, 'utf8');
  for (const tag of recordRootTags(source)) {
    assert.doesNotMatch(tag, /data-action=/u, `a landing teaser claiming to be a control: ${tag.slice(0, 120)}`);
  }
});
