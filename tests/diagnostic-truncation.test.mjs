import assert from 'node:assert/strict';
import test from 'node:test';
import { boundedDiagnosticMessage } from '../packages/shared/scripts/context-brief.mjs';

// Aggregating the gates made each message a list. The old blind 320-character slice
// then cut the last item mid-word — "...anchor 纪念馆检索 for navi" — so the repair
// phase could not act on it and could not tell the list had continued.
const AGGREGATED = [
  'Implementation coverage is incomplete; fix every item below in one repair phase:',
  'Implementation contract anchor 悼念留言墙 for navigation:digital-memorial-portal-comments is missing on client',
  'Missing implementation evidence for navigation:digital-memorial-portal-comments on test',
  'Implementation contract anchor 纪念馆检索 for navigation:digital-memorial-portal-home is missing on client',
  'Implementation contract anchor 发送记忆 for navigation:digital-memorial-portal-submit-memory is missing on client',
].join('\n');

test('an aggregated list survives whole, since acting on it is the point', () => {
  const bounded = boundedDiagnosticMessage(AGGREGATED);

  assert.equal(bounded, AGGREGATED);
  for (const anchor of ['悼念留言墙', '纪念馆检索', '发送记忆']) {
    assert.ok(bounded.includes(anchor), `${anchor} must reach the repair phase`);
  }
});

test('an over-budget list is cut between items and says how many remain', () => {
  const many = ['header:', ...Array.from({ length: 40 }, (_, i) => `item ${i} ${'x'.repeat(40)}`)];
  const bounded = boundedDiagnosticMessage(many.join('\n'));
  const lines = bounded.split('\n');

  assert.ok(bounded.length <= 900);
  assert.match(lines.at(-1), /^\(\+\d+ more of the same kind/u);
  // Every retained item is whole: no line is a prefix of an item it truncated.
  for (const line of lines.slice(1, -1)) assert.match(line, /x{40}$/u);
});

test('a single-line diagnostic keeps the tight budget', () => {
  assert.equal(boundedDiagnosticMessage('x'.repeat(500)).length, 320);
});

test('a short message is returned untouched', () => {
  assert.equal(boundedDiagnosticMessage('one defect'), 'one defect');
  assert.equal(boundedDiagnosticMessage(undefined), '');
});
