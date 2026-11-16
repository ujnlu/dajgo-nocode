// `forge explain` is keyed by the text a gate printed. A command name is the most
// natural thing to type at it and the one thing it cannot answer: `forge explain "forge
// derive"` returned thirteen unrelated topics and no hint that the key is a message, so
// the reader's next move was to read all thirteen.

import assert from 'node:assert/strict';
import test from 'node:test';

import { explain } from '../packages/forge/scripts/explain.mjs';

test('a command with no topic is answered as a command, in one line', () => {
  for (const query of ['forge doctor', 'doctor', 'DOCTOR']) {
    const answer = explain(query);
    assert.equal(answer.status, 'blocked');
    assert.match(answer.detail, /is a command, and this explains messages/u);
    assert.match(answer.detail, /whether this install can run/u);
    assert.match(answer.next, /--help/u);
    // The topic wall is not the answer to this question.
    assert.equal(answer.topics, undefined, `topics dumped for "${query}"`);
  }
  // Every command forge dispatches has an answer here — a topic or a blurb — so none of
  // them lands on the topic wall.
  for (const command of ['menu', 'cost', 'install', 'data', 'scaffold', 'fixtures', 'repair']) {
    const answer = explain(command);
    assert.ok(
      answer.status === 'ok' || /is a command/u.test(answer.detail ?? ''),
      `"${command}" fell through to the topic list`,
    );
  }
});

test('a command that has grown a real topic answers with the topic', () => {
  // `derive` has one, and a topic says more than a one-line blurb ever could. The
  // fallback is for the commands that do not.
  const answer = explain('forge derive');
  assert.equal(answer.status, 'ok');
  assert.equal(answer.topic, 'derive');
});

test('a gate message still wins over a command name that appears in it', () => {
  // `verify` is both a command and a trigger word for a topic. The topic is the better
  // answer and must keep winning.
  const answer = explain('verify');
  assert.equal(answer.status, 'ok');
  assert.equal(answer.topic, 'static-verify');

  const identity = explain('identities must be unique');
  assert.equal(identity.status, 'ok');
  assert.equal(identity.topic, 'identity-field');
});

test('an unrecognised query says what the key is', () => {
  const answer = explain('why is the sky blue');
  assert.equal(answer.status, 'blocked');
  assert.match(answer.hint, /the text a gate printed, not a command name/u);
  // Here the topic list is genuinely the next best thing.
  assert.ok(Array.isArray(answer.topics) && answer.topics.length > 0);
});
