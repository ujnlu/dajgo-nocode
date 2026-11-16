// A `filledBy` field is the result of a step somebody other than the creator takes, and
// the seeding loop deals lifecycle states round-robin — so a row lands in the state that
// says the step ran. Measured on this repo's own fitness run: `ClientQuestion` seeded
// 已回复 with an empty 教练回复 and `ExerciseSubmission` seeded 已评估 with an empty 教练评语.
// The record asserts, in the product's own voice, that a coach answered and shows no answer.
import assert from 'node:assert/strict';
import test from 'node:test';
import { owesFilledBy, statesPastStart, UNRESOLVED_LONGTEXT_ZH } from '../scripts/fixtures.mjs';

const LIFECYCLE = {
  name: 'status',
  type: 'status',
  options: [{ value: '待回复' }, { value: '已回复' }],
  transitions: [{ from: '待回复', to: '已回复', label: '标记已回复' }],
};
const REPLY = { name: 'coachReply', label: '教练回复', type: 'longText', filledBy: 'staff' };

test('a state something moved the record into is read off the transitions', () => {
  assert.deepEqual([...statesPastStart(LIFECYCLE)], ['已回复']);
});

test('declaration order answers only a lifecycle that declared no transitions', () => {
  const states = statesPastStart({ options: [{ value: 'A' }, { value: 'B' }, { value: 'C' }] });
  assert.deepEqual([...states], ['B', 'C']);
});

test('the starting state owes nothing — a queue whose pending rows are empty is a queue', () => {
  assert.equal(owesFilledBy(REPLY, '待回复', statesPastStart(LIFECYCLE)), false);
});

test('a state past the start owes the result of the step that reached it', () => {
  assert.equal(owesFilledBy(REPLY, '已回复', statesPastStart(LIFECYCLE)), true);
});

// The trade the promotion must never make: `valueForField` answers an unresolvable
// required relation with `undefined`, which the caller reports as `unresolved` and which
// blocks `--apply`. A record that overstates itself is worse than one missing a field;
// a run that does not finish is worse than both.
test('only a text-shaped field is promoted, so no unresolvable required field is invented', () => {
  const past = statesPastStart(LIFECYCLE);
  for (const type of ['relation', 'date', 'number', 'image', 'file', 'status']) {
    assert.equal(owesFilledBy({ ...REPLY, type }, '已回复', past), false, type);
  }
  for (const type of ['text', 'longText', 'richtext', 'markdown']) {
    assert.equal(owesFilledBy({ ...REPLY, type }, '已回复', past), true, type);
  }
});

test('a field nobody else fills, and one already required, are both left alone', () => {
  const past = statesPastStart(LIFECYCLE);
  assert.equal(owesFilledBy({ ...REPLY, filledBy: undefined }, '已回复', past), false);
  assert.equal(owesFilledBy({ ...REPLY, filledBy: '  ' }, '已回复', past), false);
  assert.equal(owesFilledBy({ ...REPLY, required: true }, '已回复', past), false);
});

// What the promotion resolves to is the marker the integrity gate already recognises, not
// an invented sentence: this generator does not know what a coach said, and says so.
test('the marker is what a promoted long text lands on', () => {
  assert.match(UNRESOLVED_LONGTEXT_ZH, /^待补充/u);
});
