// The record dialog must render the record as it stands, not as the surface that opened
// it remembered it.
//
// `RecordDetailDialog` takes `record` as a *prop* — a snapshot a table row, a board card
// or a calendar cell captured at click time. Props do not change because a mutation
// succeeded. Every mutation in `business/records.ts` explicitly invalidates the active
// list/get/query projections, so the list behind the dialog repaints; the dialog went on
// rendering the object it was handed at mount.
//
// Browser-verified on a generated coffee roastery (bean-catalog, role admin), before the
// fix, in one click:
//
//   dialog BEFORE  field: 在售  stepper: 在售:current   buttons: [标记售罄, 下架]
//   -- clicked 标记售罄 -> POST manusDomain.transition 200, listingState "售罄", version 3->4
//   dialog AFTER   field: 在售  stepper: 在售:current   buttons: [标记售罄, 下架]
//   cards  AFTER   initial-coffeebean-1: 售罄
//
// The write landed, the card underneath repainted, and the dialog on screen changed
// nothing at all — not the field, not the stepper, not the offered transitions. That is
// indistinguishable from an inert control, which is a thing a user clicks again. Only
// closing and reopening showed the new state.
//
// These tests therefore do not check that the file mentions `useRecord`. They check the
// coupling that broke: that every expression which renders *record state* is fed by the
// query-backed value rather than by the prop, and that the prop still owns the things it
// legitimately owns (whether the dialog is open, and which id it is marked with). A fix
// that re-read the record but left one of the four consumers on the snapshot would still
// ship a stepper that lies.
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import path from 'node:path';
import test from 'node:test';
import { fileURLToPath } from 'node:url';

const REPO = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..');
const DIALOG = path.join(REPO, 'packages/nocode/template-fragment/structures/record-detail-dialog.tsx');

// Comments in this file talk about `record` constantly — including the comment explaining
// this very bug — so a naive scan for the identifier reports the defect it documents.
function code(source) {
  return source
    .replace(/\/\*[\s\S]*?\*\//gu, '')
    .split('\n')
    .map(line => line.replace(/\/\/.*$/u, ''))
    .join('\n');
}

const SOURCE = code(readFileSync(DIALOG, 'utf8'));

test('the dialog re-reads the open record from the domain query', () => {
  // Keyed on the prop's id, so the query follows whichever record the caller opened, and
  // disables itself when the dialog is closed.
  assert.match(
    SOURCE,
    /useRecord\(\s*entity\s*,\s*record\?\.id\s*\)/u,
    'the dialog must ask the domain for the record it was handed the id of',
  );
  // And the snapshot stays as the fallback: without it the dialog opens on an empty frame
  // for as long as the `get` takes, which is a flash of nothing on every single open.
  assert.match(SOURCE, /\?\?\s*record\s*;/u, 'the prop must remain the fallback while the query is in flight');
});

// Each entry is a call site that renders or acts on the record's *current* state. The
// capture is whatever expression was passed, and none of them may be the bare prop.
const STATE_CONSUMERS = [
  ['available transitions', /useTransitions\(\s*entity\s*,\s*([A-Za-z?.]+)\s*\)/u],
  ['the stepper\'s current state', /current=\{typeof\s+([A-Za-z]+)\[lifecycle\.field\]/u],
  ['the transition it runs', /transition\(\s*([A-Za-z]+)\s*,\s*to\s*\)/u],
  ['the fields it prints', /record=\{([A-Za-z]+)\}/u],
  ['the custom action it runs', /run\(\s*([A-Za-z]+)\s*,\s*action\.id\s*\)/u],
];

for (const [what, pattern] of STATE_CONSUMERS) {
  test(`${what} reads the live record, not the prop snapshot`, () => {
    const match = SOURCE.match(pattern);
    assert.ok(match, `could not find the call site for ${what} — it was rewritten, so this test no longer guards it`);
    assert.notEqual(
      match[1],
      'record',
      `${what} reads the \`record\` prop, which does not change when a mutation succeeds`,
    );
  });
}

test('the prop still owns whether the dialog is open and which record it marks', () => {
  // The fallback means `current` is non-null slightly longer than `record` is — it holds
  // the last query result. Opening on `current` would leave the dialog up after the
  // caller closed it, and marking it with `current?.id` would keep a stale id in the DOM
  // that browser QA reads as the open record.
  assert.match(SOURCE, /<Dialog\s+open=\{record\s*!==\s*null\}/u);
  assert.match(SOURCE, /data-record-detail=\{record\?\.id\}/u);
});

test('every structure that opens this dialog gets the fix', () => {
  // There is one implementation, which is the reason the fix is worth making here rather
  // than in each surface. If a second copy ever appears, this test is where that shows up.
  const copies = ['dashboard-view', 'entity-list-view', 'entity-view-adapters', 'entity-detail-view']
    .filter(name => readFileSync(
      path.join(REPO, `packages/nocode/template-fragment/structures/${name}.tsx`), 'utf8',
    ).includes('RecordDetailDialog'));
  assert.deepEqual(copies.length, 4, 'all four record-opening structures should share the one dialog');
});
