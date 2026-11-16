import assert from 'node:assert/strict';
import test from 'node:test';

import { explain } from '../scripts/explain.mjs';

// `forge explain "<the message a gate printed>"` is the contract SKILL.md makes in as
// many words: ask rather than read. A message the flow prints and this command cannot
// answer breaks it in the worst way — the reader did exactly what they were told, pasted
// the banner verbatim, and got the catalogue of thirty titles back.
//
// It happened on the one message with a banner of its own. `INDUSTRY PACK UNDER-COVERS
// THIS REQUEST` is printed by `brief`, is the decision point between `derive`, `extend`
// and proceeding, and had no entry here. So the printed strings are listed and asserted
// rather than assumed: adding a coded message to the flow without an answer for it is
// now a failing test.
const PRINTED = [
  // brief — the coverage family
  'INDUSTRY PACK UNDER-COVERS THIS REQUEST',
  'NO INDUSTRY PACK MATCHED',
  'CONTENT_ONLY_PACK',
  // scaffold — what pruning kept, dropped and could not cover
  'uncoveredByContract',
  'promptScopeRestored',
  'CONTRACT_LAYER_INVALID',
  // the payload commands
  'DERIVE_INVALID',
  'EXTEND_INVALID',
  'LOCAL_PACK_AUDIENCE_MISMATCH',
  // fixtures and its data
  'FIXTURES_INVALID',
  'FIXTURE_PLAN_INVALID',
  'one image repeated',
  // The two the photograph rules grew when they stopped being absolute: a repeat that ran
  // out of pool, and a blank an attachment has no column to fill.
  'more records than photographs',
  'an image field the attachment has no column for',
  'invalid date or time values in ExpenseRecord.expenseDate; date uses YYYY-MM-DD and '
    + 'datetime uses ISO 8601 such as YYYY-MM-DDTHH:mm:ss.sssZ',
  // the static gates
  'gate: locale',
  'column the provider never fills',
  // 相邻的那条:一个能填而没人填的列。降为报告之后读者更会来问它,而它此前落在一个
  // 完全无关的设计 topic 上。
  'column no record fills',
  'identifying column the provider never fills',
  'disagrees with itself about',
  'missing empty state',
  'missing create entry',
  'unexpected visible fields',
  'loading with no absence branch',
  'gate: photographs',
  // preview, repair
  'PORT_IN_USE',
  'REPAIR_PLAN_ERROR',
  // page-projection.mjs's own sentence for a mutation form's missing fields — distinct
  // from the browser pass's `missing create fields` / `missing update fields` shorthand,
  // and paste-verbatim of a message this static gate actually prints was reaching the
  // topic catalogue instead of `form-projection` until this line existed.
  "restaurant-reserve's create form has to project 7 field(s); customerName, phone, "
    + 'preferredDate, preferredTime, partySize, seatPreference, note appear nowhere in this file',
];

test('every message the flow prints has an answer here', () => {
  const unanswered = PRINTED.filter(message => explain(message).status !== 'ok');
  assert.deepEqual(unanswered, [], 'paste-the-failure is the documented way to use this command');
});

test('each of them lands on a topic that is about it', () => {
  for (const [message, expected] of [
    ['INDUSTRY PACK UNDER-COVERS THIS REQUEST', 'pack-coverage'],
    ['CONTENT_ONLY_PACK', 'pack-coverage'],
    ['uncoveredByContract', 'prompt-scope'],
    ['missing empty state', 'empty-state'],
    ['loading with no absence branch', 'loading-forever'],
    ['gate: photographs', 'business-photographs'],
    [
      "restaurant-reserve's create form has to project 7 field(s); customerName, phone, "
        + 'preferredDate, preferredTime, partySize, seatPreference, note appear nowhere in this file',
      'form-projection',
    ],
  ]) {
    assert.equal(explain(message).topic, expected, message);
  }
});

// The alarm is a decision with three answers and naming only one of them is how a run
// ends up authoring a domain it did not need.
test('the coverage answer names all three outcomes and the two neighbours', () => {
  const topic = explain('INDUSTRY PACK UNDER-COVERS THIS REQUEST');
  assert.match(topic.fix, /forge derive/u, 'wrong industry');
  assert.match(topic.fix, /forge extend/u, 'right industry, missing pieces');
  assert.match(topic.fix, /[Ff]alse alarm/u, 'and the case where nothing is wrong');
  assert.match(topic.fix, /CONTENT_ONLY_PACK/u);
  assert.match(topic.rule, /confidence/u, 'because confidence is the number it is not');
});
