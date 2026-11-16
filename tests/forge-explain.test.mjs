// A recorded run spent 18 tool calls reading this Skill's own scripts, and 16 more
// inside the runtime modules the brief describes, to recover three rules the gates had
// already named. `forge explain` is those rules, keyed by the text a run actually sees.
import assert from 'node:assert/strict';
import test from 'node:test';

const { explain, EXPLAIN_TOPIC_IDS } = await import('../packages/forge/scripts/explain.mjs');

test('the messages that sent a run into the source each resolve to a topic', () => {
  // Left column: verbatim from the recorded run's tool results.
  for (const [message, topic] of [
    ['FIXTURE_PLAN_INVALID: Employee identities must be unique, and 79 records repeat', 'identity-field'],
    ['Employee repeats one record: name zhangyuyu and Alice differ in nothing else', 'identity-field'],
    ['monthlyexpense-list has unexpected visible fields:月份,在职人数,饮料总价', 'declared-columns'],
    ['monthlyexpense-list:missing update fields:month,beverageTotal,snackTotal', 'form-projection'],
    ['expenserecord-list:missing create entry', 'form-projection'],
    ['audit:contract-navigation:locator.click waiting for locator(\'[data-manus-qa-selector-option="selector-0-0"]\')', 'qa-markers'],
    ['mobile.inertActionFailures: business-command-missing-contract-marker:编辑人数', 'qa-markers'],
    ['preview shiftedFromRequestedPort 4310', 'preview'],
  ]) {
    const answer = explain(message);
    assert.equal(answer.status, 'ok', message);
    assert.equal(answer.topic, topic, message);
  }
});

test('an answer states the rule, why it is one, and what to change', () => {
  const answer = explain('has unexpected visible fields');
  for (const field of ['rule', 'why', 'fix', 'where']) {
    assert.equal(typeof answer[field], 'string', `${field} is answered`);
    assert.ok(answer[field].length > 40, `${field} says something`);
  }
});

test('the column rule says there is no limit, because that is the question that was asked', () => {
  // The run went looking for a column *count* in three files. There isn't one.
  const answer = explain('column limit');
  assert.equal(answer.topic, 'declared-columns');
  assert.match(answer.rule, /no column \*limit\*/u);
});

test('a topic id resolves to itself', () => {
  for (const id of EXPLAIN_TOPIC_IDS) assert.equal(explain(id).topic, id);
});

test('no argument returns the catalogue, not every entry', () => {
  const answer = explain();
  assert.equal(answer.status, 'ok');
  assert.equal(answer.topics.length, EXPLAIN_TOPIC_IDS.length);
  for (const topic of answer.topics) {
    assert.deepEqual(Object.keys(topic).sort(), ['id', 'title'], 'the catalogue is names, not content');
  }
});

test('an unknown message is blocked and says where else to look', () => {
  const answer = explain('why is the sky blue');
  assert.equal(answer.status, 'blocked');
  assert.match(answer.next, /authoring-contract/u);
  assert.ok(answer.topics.length > 0, 'a miss still shows what is here');
});
