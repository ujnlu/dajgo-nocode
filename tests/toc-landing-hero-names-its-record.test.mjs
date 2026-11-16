// The landing hero's photograph says which record it is showing.
//
// `RecordImage` is the one surface on a consumer landing page that reads records and
// draws no record. It calls `useRecords(entity)`, maps every row to its image field and
// keeps the first non-empty *string* — so by the time it rendered, the row that string
// came from was gone, and there was no id left to attach. `toc-landing-record-identity`
// pins the other five shapes through their `key={record.id}`; the hero has no loop and
// no key, so it sat outside that test's reach and outside the marker convention.
//
// What that cost, measured on a generated coffee roastery (18 Views, toc/toc-storefront):
//
//     1280x720   header 124px + hero band 531px = 655px
//                first [data-record-id] at y=811   ->  foldWork false, prose 116
//     1440x900   same page, same markup            ->  the same card clears the fold
//
// forge's fold audit runs at the collector's own desktop viewport, 1280x720. The earlier
// pass measured at 1440x900 and read the page as fine. Both numbers are correct about
// different viewports, which is why the fix is not padding: to lift the first teaser card
// over a 720px fold the band has to lose about ninety pixels on every product, and a
// header that grows by one line, or a title that wraps, spends it again.
//
// The hero already had business surface in it — a photograph of a real row of a real
// entity — and was failing an audit that looks for a record because it never said it was
// one. So it names its subject now: the record's own primary field as a caption, with
// `data-record-id` on the figure and `data-field-value` on the text, the same two markers
// every other record surface in this renderer carries. That reads better as a page, too;
// an anonymous product photograph tells a first-time visitor nothing about what is sold.
//
// This does not soften the audit. `FOLD_WORK_SELECTOR` still asks for a record, a bound
// value, a form control or a real body of reading, and a decorative hero — an
// illustration, a stock photograph, a gradient — is still none of them: it is not a row
// of an entity, it has no id, and it gets no caption. What changed is that a hero that
// genuinely is one now declares it.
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

// `RecordImage`'s body: from its declaration to the start of the next top-level `function`
// or `const` at column 0. The file declares one component per top-level binding, so the
// next unindented declaration is exactly where this one ends.
function recordImageBody(source) {
  const start = source.indexOf('function RecordImage(');
  assert.notEqual(start, -1, 'RecordImage is gone from the landing view');
  const rest = source.slice(start + 1);
  const end = rest.search(/\n(?:function |const |export )/u);
  return rest.slice(0, end === -1 ? undefined : end);
}

test('the hero picture is bound to a record, not to a loose string', () => {
  const body = recordImageBody(readFileSync(LANDING, 'utf8'));
  assert.match(
    body,
    /data-record-id=\{record\.id\}/u,
    'the hero picture draws a row of an entity and must say which row, the same as every '
      + 'other record surface — without it the front door reports no business surface',
  );
  // The id has to come from the row the picture is of. Holding a record in scope but
  // sourcing the picture from somewhere else would satisfy the assertion above while
  // captioning one product with another's photograph.
  //
  // Written against the `record[field]` binding, not against the JSX attribute carrying
  // it: this read `src={String(record[field])}` on a bare `<img>`, and the same picture
  // drawn through the shared `RecordThumb` is `value={record[field]}` -- the id, the
  // caption and the photograph still come from one row, which is the whole claim.
  assert.match(
    body,
    /(?:src|value)=\{(?:String\()?record\[field\]\)?\}/u,
    'the picture must be the image field of the same record whose id and caption it carries',
  );
  // And what it does when that photograph will not load. `display: none` on the `img`
  // was the old answer and it is wrong here in a way it is not on a card: the hero's
  // two-column grid is committed from the *contract* -- `heroMedia` is decided by whether
  // the entity has an image field, before any record exists -- so hiding the image does
  // not collapse the column, it empties it. Half a landing hero of nothing, with the
  // caption underneath still naming the record whose picture is missing.
  assert.match(
    body,
    /<RecordThumb[\s\S]{0,200}?fallback=\{<NoPhoto/u,
    'an unreachable photograph must fall back to the shared placeholder, not to a hole',
  );
  // Comments stripped first: the component quotes `display: none` directly above the
  // fallback, as the reason it has one. A check that reads prose as code fails on the
  // file that documents the fix best.
  const executable = body
    .replace(/\{\/\*[\s\S]*?\*\/\}/gu, '')
    .replace(/^\s*\/\/.*$/gmu, '');
  assert.doesNotMatch(
    executable,
    /display\s*[=:]\s*'?none'?/u,
    'the hero must not hide its own media box; the column is committed before the data is',
  );
});

test('the hero picture captions itself with a real field value', () => {
  const body = recordImageBody(readFileSync(LANDING, 'utf8'));
  assert.match(
    body,
    /data-field-value=\{primary\}/u,
    'the caption must declare the field it renders, like every other bound value here',
  );
  assert.match(
    body,
    // `displayFieldOf`, not `primaryFieldOf`: 9734e53 split the two on purpose — the
    // identifier is what a URL carries and a relation stores, the display field is what a
    // person reads. A caption keyed on the identifier is how a 候选人 column came to read
    // `CAN-0009` down every row. That commit renamed the helper here and left this
    // assertion naming the old one, so the suite has been red on it since.
    /displayFieldOf\(entity,\s*recordFields\)/u,
    'the caption names the record by a field the row really carries, not by an absent or identifying field',
  );
});

test('the hero is still the only caller, so the caption belongs to the hero', () => {
  // If a second call site appears — a section thumbnail, say — the caption follows it
  // there, and a thumbnail that repeats its card's title is a different decision than
  // the one this file argues for. Fail here so that decision is made deliberately.
  const source = readFileSync(LANDING, 'utf8');
  const calls = [...source.matchAll(/<RecordImage\b/gu)];
  assert.equal(calls.length, 1, `expected RecordImage to draw only the hero, found ${calls.length} uses`);
});
