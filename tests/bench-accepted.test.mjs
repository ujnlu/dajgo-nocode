// `bench.accepted` answers the one question a benchmark exists to answer — did this
// run actually pass — and for its whole life it answered `false` to every run ever
// measured, including the ones that passed.
//
// The shape, recorded from bench run7 (three lanes, browser QA on, 2026-08-28):
//
//   lane prd-2-tob-settlement:  status ok, verify ok, browserQa ok, no verifyExit
//                               -> accepted: false, acceptedWhy: "verify ok; browserQa ok"
//
// A boolean and the prose explaining it, disagreeing in the same object. The cause is
// one comparison value: `run.verify.status` is copied verbatim out of `nocode verify`'s
// JSON, whose top-level vocabulary is `ok` / `blocked` and never `pass`. `pass` is a
// *per-gate* word (`{gate: 'typecheck', status: 'pass'}`), and comparing the top-level
// field against it is false for every run that has ever been or ever could be measured.
//
// The irony worth keeping: `accepted` was introduced to fix the opposite misreading —
// `"status":"ok"` sitting beside `"verify":"blocked"` and being read as a pass, twice.
// It broke in the other direction and reported the real passes as unaccepted.
//
// So these tests pin both directions, and pin them against what the producer actually
// emits rather than against a word chosen from memory: one live call to the real
// `verify()` for the refusing word, and the recorded run7 lanes for both.
import assert from 'node:assert/strict';
import { mkdtempSync, rmSync } from 'node:fs';
import { tmpdir } from 'node:os';
import path from 'node:path';
import test from 'node:test';

import { acceptance } from '../bench/run.mjs';
import { verify } from '../packages/nocode/scripts/verify.mjs';

// The three lanes of run7, as `bench/run.mjs` recorded them. Not invented shapes: these
// are the `status` / `verify` / `verifyExit` fields copied out of the run's own
// bench.json, which is why they are the right thing to assert against — whatever
// `acceptance` decides, it decides over exactly this.
const RUN7 = {
  'prd-1-toc-freediving': {
    status: 'ok',
    verifyExit: 1,
    verify: {
      status: 'blocked',
      gates: [{ gate: 'typecheck', status: 'pass' }, { gate: 'data', status: 'skip' }],
      browserQa: { status: 'blocked', findings: { routeStateFailures: 3 } },
    },
  },
  'prd-2-tob-settlement': {
    status: 'ok',
    verify: {
      status: 'ok',
      gates: [{ gate: 'typecheck', status: 'pass' }, { gate: 'data', status: 'skip' }],
      browserQa: { status: 'ok', findings: {} },
    },
  },
  'prd-3-tob-content-studio': {
    status: 'ok',
    verifyExit: 1,
    verify: {
      status: 'blocked',
      gates: [{ gate: 'typecheck', status: 'pass' }, { gate: 'contract-defects', status: 'warn' }],
      browserQa: { status: 'blocked', findings: { inertActionFailures: 1 } },
    },
  },
};

// The producer's own words, live. `verify()` over a directory holding no app runs
// forge's static gates for real and returns its own top-level verdict — the point is
// that the word comes from the code under test's actual upstream, not from this file.
//
// In a temp directory, never in the repository: forge records a gate baseline under
// `<root>/.manus/` on its way through, so pointing this at a repo path makes running
// the tests a write to the tree under test.
test('the refusing word is the producer\'s own, and `accepted` refuses it', async t => {
  const root = mkdtempSync(path.join(tmpdir(), 'bench-accepted-'));
  t.after(() => rmSync(root, { recursive: true, force: true }));
  const result = await verify(root);
  assert.equal(
    result.status,
    'blocked',
    'nocode verify\'s top-level failure word is `blocked` — if this changed, the '
      + 'comparison in bench/run.mjs has to change with it',
  );
  assert.notEqual(
    result.status,
    'pass',
    '`pass` is a per-gate status and never a top-level one; comparing the top-level '
      + 'field against it is the defect these tests exist for',
  );
  const { accepted, acceptedWhy } = acceptance({ status: 'ok', verify: { status: result.status }, verifyExit: 1 });
  assert.equal(accepted, false, 'a blocked verify is not an accepted run');
  assert.match(acceptedWhy, /blocked/u);
});

test('a run whose verify passed is accepted (run7 lane prd-2-tob-settlement)', () => {
  const { accepted, acceptedWhy } = acceptance(RUN7['prd-2-tob-settlement']);
  assert.equal(
    accepted,
    true,
    'every dimension of this lane was green and the harness called it unaccepted',
  );
  assert.equal(acceptedWhy, null, 'an accepted run has nothing to explain');
});

test('a blocked verify is still refused (run7 lanes prd-1 and prd-3)', () => {
  for (const label of ['prd-1-toc-freediving', 'prd-3-tob-content-studio']) {
    const { accepted, acceptedWhy } = acceptance(RUN7[label]);
    assert.equal(accepted, false, `${label} had a blocked verify and must not be accepted`);
    assert.match(acceptedWhy, /verify blocked \(exit 1\); browserQa blocked/u, label);
  }
});

// The fix is one comparison value, and the wrong way to make it is to widen the
// comparison to accept both words. `pass` reaching that field at all would mean a
// per-gate status had been copied into the top-level slot, which is a defect upstream
// rather than a run to accept.
test('`pass` is a gate word and is not accepted as a top-level verdict', () => {
  const { accepted, acceptedWhy } = acceptance({
    status: 'ok',
    verify: { status: 'pass', gates: [{ gate: 'typecheck', status: 'pass' }] },
  });
  assert.equal(accepted, false);
  assert.match(acceptedWhy, /verify pass/u);
});

// forge's own `--static` word, which reaches this field through verify.mjs's
// pass-through branch. Its whole reason for existing is to say "not verified yet":
// accepting it would certify a run whose browser pass never happened.
test('`static-ok` is not a pass and is not accepted', () => {
  assert.equal(acceptance({ status: 'ok', verify: { status: 'static-ok' } }).accepted, false);
});

test('a verify that emitted no JSON verdict is not accepted', () => {
  const { accepted, acceptedWhy } = acceptance({
    status: 'ok',
    verify: { status: 'blocked', why: 'verify emitted no JSON verdict' },
  });
  assert.equal(accepted, false);
  assert.match(acceptedWhy, /verify blocked/u);
});

test('a green verify with a non-zero exit is not accepted', () => {
  const { accepted, acceptedWhy } = acceptance({
    status: 'ok',
    verifyExit: 1,
    verify: { status: 'ok', browserQa: { status: 'ok' } },
  });
  assert.equal(accepted, false, 'the exit code disagreeing with the verdict is itself a reason to look');
  assert.match(acceptedWhy, /\(exit 1\)/u);
});

test('a pipeline that never reached verify is refused by stage, not by verdict', () => {
  const { accepted, acceptedWhy } = acceptance({ status: 'failed', failedStage: 'scaffold' });
  assert.equal(accepted, false);
  assert.equal(acceptedWhy, 'pipeline failed at scaffold');
});

// Why `acceptance` does not also and-in `browserQa`, checked rather than assumed.
//
// It looks like a missing condition — a top-level `ok` beside a blocked browser pass is
// exactly the "green headline over a red gate" this field exists to prevent. But that
// pair is not a shape verify.mjs can emit: `withBrowserPass` derives both words from one
// `passed` boolean (`status: passed ? 'ok' : 'blocked'` and `browserQa.status` from the
// same expression), and every other branch that sets `browserQa` sets the top level to
// `blocked` in the same object. All three run7 lanes agree — ok/ok, blocked/blocked,
// blocked/blocked. So the top-level word already carries the browser verdict, and
// re-checking it here would be a second source of truth for one fact.
//
// If that ever decouples upstream, this is the test that says so.
test('the top-level verify status already carries the browser verdict', () => {
  for (const [label, run] of Object.entries(RUN7)) {
    assert.equal(
      run.verify.status,
      run.verify.browserQa.status,
      `${label}: verify.mjs derives both from one boolean; if these can differ, `
        + '`acceptance` needs a condition it does not currently have',
    );
  }
});

// The law the defect broke, stated over every combination rather than over one lane.
//
// `acceptedWhy` is built from the same fields as `accepted`, so the two cannot disagree
// unless the comparison reads a field differently from the prose — which is exactly what
// happened. A run that names no problem must be accepted, and a run that is accepted
// must name no problem. This fails on the pre-fix code at the first clean shape, and it
// keeps failing for any future comparison value the producer does not emit.
//
// The cross-product walks only shapes verify.mjs can actually produce: `browserQa` is
// coupled to the top-level status per the test above, rather than varied against it,
// because asserting over a pair the producer cannot emit tests nothing and fails for
// the wrong reason.
test('`accepted` and `acceptedWhy` never contradict each other', () => {
  const statuses = ['ok', 'blocked', 'static-ok', 'requirement-gap', 'pass', undefined];
  const exits = [undefined, 0, 1];
  const gateSets = [
    [],
    [{ gate: 'typecheck', status: 'pass' }],
    [{ gate: 'typecheck', status: 'fail' }],
  ];
  // A run that asked for no browser pass carries no `browserQa` at all; one that did
  // carries the same word as the top level, or `skipped` when a static gate failed
  // first and the browser was never opened.
  const browserQaFor = status => (status === 'ok'
    ? [undefined, { status: 'ok' }]
    : [undefined, { status: 'blocked' }, { status: 'skipped' }]);

  let cleanSeen = 0;
  let shapes = 0;
  for (const status of statuses) {
    for (const verifyExit of exits) {
      for (const gates of gateSets) {
        for (const browserQa of browserQaFor(status)) {
          const run = { status: 'ok', verifyExit, verify: { status, gates, browserQa } };
          const { accepted, acceptedWhy } = acceptance(run);
          shapes += 1;

          // "Clean by the run's own account" is read off the fields, independently of
          // whatever `acceptance` concluded from them.
          const clean = status === 'ok'
            && !verifyExit
            && !gates.some(gate => gate.status === 'fail');
          if (clean) cleanSeen += 1;

          assert.equal(
            accepted,
            clean,
            `accepted disagreed with the fields for ${JSON.stringify({ status, verifyExit, gates, browserQa })}`,
          );
          assert.equal(
            acceptedWhy === null,
            accepted,
            'a run is explained exactly when it is not accepted',
          );
        }
      }
    }
  }
  assert.ok(cleanSeen > 0, 'the cross-product must contain runs that should be accepted');
  assert.ok(shapes - cleanSeen > 0, 'and runs that should not be');
});
