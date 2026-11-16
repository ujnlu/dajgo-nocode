import test from 'node:test';
import assert from 'node:assert/strict';
import { omitRepeatedRationale } from '../scripts/verify.mjs';

// `summariseWaived` moved the waived *findings* out of this response and left the fixed
// prose beside them. That prose is byte-identical on every run: 656 bytes of
// `notApplicableByDesign.why` and ~1,100 of `capabilities.why` + `.note`. Four verify runs
// in one session is ordinary, and a tool result stays in the context of every turn that
// follows it, so three of those four are paid repeatedly for an argument that has not
// changed. What must survive the trim is everything a reader acts on.
const verdict = () => ({
  status: 'ok',
  results: [{ gate: 'typecheck', status: 'pass' }],
  capabilities: {
    status: 'warn',
    undrawable: [{ view: 'upload-meal', kind: 'Form', undrawable: ['delete'], why: 'draws create', fix: 'move it' }],
    why: 'A capability the contract declares that the product does not offer…',
    note: 'A warning, not a failure…',
  },
  notApplicableByDesign: {
    gates: ['projection', 'authorship'],
    why: 'These gates check that a View\'s own page-file source…',
    counts: { projection: 40, authorship: 2 },
    examples: [{ file: 'client/src/pages/views/admins.tsx', check: 'one renderer behind many pages' }],
    reportPath: '/app/.manus/waived-findings.json',
    read: 'cat /app/.manus/waived-findings.json',
  },
});

test('the fixed rationale is said once and pointed at afterwards', () => {
  const first = omitRepeatedRationale(verdict(), []);
  assert.match(first.verdict.capabilities.why, /^A capability the contract declares/u,
    'the first run must carry the argument in full');
  assert.ok(first.verdict.capabilities.note, 'the first run must carry the note');
  assert.match(first.verdict.notApplicableByDesign.why, /^These gates check/u);

  const second = omitRepeatedRationale(verdict(), first.said);
  for (const why of [second.verdict.capabilities.why, second.verdict.notApplicableByDesign.why]) {
    assert.match(why, /said once per app root/u, 'the repeat still carries the whole paragraph');
    // A pointer that names nothing is a silence. SKILL.md's routing table already sends a
    // reader to this file for this exact question.
    assert.match(why, /verify-waivers\.md/u, 'the repeat drops the paragraph without saying where it went');
  }
  assert.equal(second.verdict.capabilities.note, undefined, 'the repeated note survives');
});

test('nothing a reader acts on is trimmed with it', () => {
  const { verdict: trimmed } = omitRepeatedRationale(verdict(), ['capabilities:why', 'waived:why']);
  assert.equal(trimmed.status, 'ok');
  assert.deepEqual(trimmed.results, [{ gate: 'typecheck', status: 'pass' }]);
  assert.equal(trimmed.capabilities.status, 'warn');
  // The per-View entries are the actionable half and each one's `why`/`fix` is about *that*
  // View, not about the mechanism -- they change run to run and must never be collapsed.
  assert.deepEqual(trimmed.capabilities.undrawable, verdict().capabilities.undrawable);
  for (const key of ['gates', 'counts', 'examples', 'reportPath', 'read']) {
    assert.deepEqual(trimmed.notApplicableByDesign[key], verdict().notApplicableByDesign[key],
      `the waiver's ${key} was trimmed with the prose`);
  }
});

// Keyed, not counted: a block that appears for the first time on round four is still
// explained in full, the same property forge's `omitRepeatedAdvice` has.
test('a block first seen late is still explained', () => {
  const { verdict: trimmed } = omitRepeatedRationale(verdict(), ['waived:why']);
  assert.match(trimmed.capabilities.why, /^A capability the contract declares/u);
  assert.match(trimmed.notApplicableByDesign.why, /said once per app root/u);
});

test('a verdict carrying neither block is returned untouched', () => {
  const bare = { status: 'ok', results: [] };
  const { verdict: trimmed, said } = omitRepeatedRationale(bare, ['capabilities:why']);
  assert.deepEqual(trimmed, bare);
  assert.deepEqual(said, ['capabilities:why']);
});
