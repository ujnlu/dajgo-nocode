import test from 'node:test';
import assert from 'node:assert/strict';
import { owesFilledBy, statesPastStart } from '../scripts/fixtures.mjs';

// A `filledBy` field holds the result of a step somebody other than the creator takes, and
// the seeding loop deals states round-robin — so row 0 opens the queue in its starting state
// and row 1 already carries the state that says the step is done. Nothing filled the result.
// Measured on this repo's fitness run: `ClientQuestion` seeded 已回复 with an empty 教练回复
// and `ExerciseSubmission` seeded 已评估 with an empty 教练评语 — the product asserting in
// its own voice that a coach answered, and then showing no answer.
const lifecycle = {
  name: 'status',
  type: 'status',
  options: [{ value: '待回复' }, { value: '已回复' }],
  transitions: [{ from: '待回复', to: '已回复', label: '标记已回复' }],
};
const reply = { name: 'coachReply', label: '教练回复', type: 'longText', filledBy: 'staff' };

test('a state something moved the record into is read off the transitions', () => {
  assert.deepEqual([...statesPastStart(lifecycle)], ['已回复']);
});

test('declaration order answers only when the payload declared no transitions', () => {
  const declared = { name: 'status', type: 'status', options: [{ value: 'A' }, { value: 'B' }, { value: 'C' }] };
  assert.deepEqual([...statesPastStart(declared)], ['B', 'C']);
});

test('a lifecycle with neither transitions nor options owes nothing', () => {
  assert.equal(statesPastStart(null).size, 0);
  assert.equal(statesPastStart({ name: 'status', type: 'status' }).size, 0);
});

test('the row still in the starting state owes nothing — a pending queue is a queue', () => {
  assert.equal(owesFilledBy(reply, '待回复', statesPastStart(lifecycle)), false);
});

test('the row whose state says the step ran owes the result of that step', () => {
  assert.equal(owesFilledBy(reply, '已回复', statesPastStart(lifecycle)), true);
});

// The defect this reproduces: with no rule, both rows resolve identically and the completed
// one ships blank.
test('without the state the two rows are indistinguishable, which is the defect', () => {
  const past = statesPastStart(lifecycle);
  assert.equal(owesFilledBy(reply, undefined, past), false);
  assert.equal(owesFilledBy(reply, '', past), false);
});

// `valueForField`'s required branch answers text with a marker, but a required `relation` it
// cannot resolve is reported `unresolved` and blocks `--apply`. Promoting one would trade a
// record that overstates itself for a run that does not finish.
test('only text-shaped fields are promoted, so no apply is ever blocked by this', () => {
  const past = statesPastStart(lifecycle);
  for (const type of ['text', 'longText', 'richText', 'markdown']) {
    assert.equal(owesFilledBy({ ...reply, type }, '已回复', past), true, type);
  }
  for (const type of ['relation', 'date', 'number', 'image', 'file', 'status']) {
    assert.equal(owesFilledBy({ ...reply, type }, '已回复', past), false, type);
  }
});

test('a field nobody else fills, and one already required, are both left alone', () => {
  const past = statesPastStart(lifecycle);
  assert.equal(owesFilledBy({ name: 'note', type: 'text' }, '已回复', past), false);
  assert.equal(owesFilledBy({ ...reply, filledBy: '  ' }, '已回复', past), false);
  assert.equal(owesFilledBy({ ...reply, required: true }, '已回复', past), false);
});
