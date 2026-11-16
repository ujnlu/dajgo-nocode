import assert from 'node:assert/strict';
import test from 'node:test';

import { askable, askableText } from '../scripts/stages.mjs';
import { explain } from '../scripts/explain.mjs';

// SKILL.md's contract is "ask rather than read", and nothing in a failing gate said so.
//
// Two measured runs of the same product, 81 and 85 minutes. The first called `forge
// explain` five times. The second called it zero times and read forge's own
// implementation instead: 127 `rg` calls, several with `-C 24` and `-C 30` returning
// 25-29KB apiece, 188KB in total and 22% of everything that run read — to work out from
// the source what a gate wanted. The gate had already said what it wanted. Nothing said
// its sentence could be pasted back.
//
// The pointer is resolved rather than mapped. `forge explain "gate: projection"` returns
// the catalogue of thirty-six topics: ten of the twenty-two gate names resolve and twelve
// do not, and a pointer that lands on a catalogue is exactly the failure
// `explain-reachability.test.mjs` exists for, arriving from the flow itself. So it is
// built from the text the gate produced, checked against the real resolver, and left off
// when nothing lands.

const resolves = query => {
  const text = String(query ?? '').trim().replace(/\s+/gu, ' ');
  if (text.length < 12) return null;
  return explain(text.slice(0, 120))?.topic ? text.slice(0, 120) : null;
};
const run = results => askable({ results, unchanged: null }, resolves).results;

test('a failing gate is handed its own message as a question', () => {
  const [result] = run([{
    gate: 'projection',
    status: 'fail',
    detail: '59 projection defect(s) the browser pass would report',
    problems: [{
      problem: 'catering lists records and renders no `data-empty-state`. A filter that '
        + 'matches nothing lands there.',
    }],
  }]);

  assert.match(result.explain, /^forge explain "/u);
  const query = result.explain.slice('forge explain "'.length, -1);
  assert.equal(explain(query).topic, 'empty-state', 'and it lands on the topic about the defect');
});

// The concrete problem beats the gate's own summary. Measured on a real failing run:
// the summary resolved `projection` to the `preview` topic, and the problem line resolved
// it to `empty-state` — the one the reader needs.
test('the most specific sentence is the one offered', () => {
  const summaryFirst = askableText({
    detail: 'a summary about the stage',
    problems: [{ problem: 'the concrete thing that is wrong' }],
  });

  assert.equal(summaryFirst[0], 'the concrete thing that is wrong');
  assert.ok(summaryFirst.includes('a summary about the stage'), 'the summary is the fallback');
});

// A pointer that lands on the catalogue is worse than none: it is the failure the
// reachability test was written for, printed by the flow itself.
test('a gate whose message answers to nothing says nothing', () => {
  const [result] = run([{
    gate: 'inventory',
    status: 'fail',
    detail: 'zzzz qqqq wwww vvvv — a sentence no topic has ever seen',
  }]);

  assert.equal('explain' in result, false);
});

test('a passing gate is not asked about, and an existing pointer is kept', () => {
  const results = run([
    { gate: 'typecheck', status: 'pass' },
    { gate: 'fixtures', status: 'fail', explain: 'forge explain "already set"', detail: 'x' },
  ]);

  assert.equal('explain' in results[0], false);
  assert.equal(results[1].explain, 'forge explain "already set"');
});

test('too short to be a question is not offered as one', () => {
  const [result] = run([{ gate: 'build', status: 'fail', detail: 'nope' }]);
  assert.equal('explain' in result, false);
});

// Every shape a gate in this flow reports its findings in. A gate that starts reporting a
// fourth one silently loses its pointer, which is the quiet half of this defect.
test('the reader is found in every shape a gate reports in', () => {
  assert.deepEqual(askableText({ problems: ['a bare string problem'] }), ['a bare string problem']);
  assert.deepEqual(askableText({ problems: [{ what: 'a what' }] }), ['a what']);
  assert.deepEqual(askableText({ problems: [{ detail: 'a detail' }] }), ['a detail']);
  assert.deepEqual(askableText({ strayActions: { detail: 'stray' } }), ['stray']);
  assert.deepEqual(askableText({ unreachableEntities: { detail: 'unreachable' } }), ['unreachable']);
  assert.deepEqual(askableText({}), []);
});
