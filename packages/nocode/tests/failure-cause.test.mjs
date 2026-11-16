import test from 'node:test';
import assert from 'node:assert/strict';
import { FAILING_STATUSES, failureCause } from '../scripts/lib/failure-cause.mjs';

// The paste this exists because of. `nocode verify <app>` on a Mac, and the whole of what
// came back was the progress line and the ledger's summary — a failure with no name:
//
//   forge verify --static: static gates only
//   nocode flow · verify fail 6.9s · 11 stages, 3 failed: 17.8s in commands, …
//
// Reproduced against this repo's own scratch roots: a blocked verify's stderr was byte-for
// -byte a green one's except for the word `fail`. Every case below is a real verdict shape
// taken from those runs or from the branch that produces it.

test('a blocked verify names the gates that failed', () => {
  // /tmp/hr4, verbatim: three failed gates among fifteen passing ones.
  const verdict = {
    status: 'blocked',
    results: [
      { gate: 'typecheck', status: 'fail', detail: "TS2322: Type 'unknown' …" },
      { gate: 'authorship', status: 'ok' },
      { gate: 'build', status: 'fail', detail: 'vite build exited 1' },
      { gate: 'click-targets', status: 'fail' },
    ],
  };
  assert.equal(failureCause(verdict, 'verify'), 'nocode verify blocked · typecheck, build, click-targets');
});

test('a passing verdict says nothing at all', () => {
  assert.equal(failureCause({ status: 'ok', results: [{ gate: 'build', status: 'ok' }] }, 'verify'), null);
  // `warn` and `pending` are verdicts a run continues from. A line here would train the
  // reader to skip the line.
  assert.equal(failureCause({ status: 'warn', why: 'projection is short' }, 'verify'), null);
  assert.equal(failureCause({ status: 'pending' }, 'budget'), null);
  assert.equal(failureCause(null, 'verify'), null);
});

test('a verdict that failed as a whole gets the sentence, not just the slug', () => {
  // scripts/scaffold.mjs's `brief-missing`: the name alone is not actionable, and the
  // prose beside it is the instruction.
  const line = failureCause({
    status: 'blocked',
    stage: 'brief-missing',
    detail: 'no forge/brief.json at /tmp/x, so there is no resolved pack for scaffold to compile',
  }, 'scaffold');
  assert.match(line, /^nocode scaffold blocked · brief-missing — no forge\/brief\.json at \/tmp\/x/u);
});

test('the line is a pointer to the verdict, never a second copy of it', () => {
  // Nine failed gates, each carrying the paragraph of `detail` and `decide` that the
  // stdout document is for. A tool result stays in context for every later turn, so a
  // stderr block that restates the findings is paid once per turn for the rest of the run.
  const long = 'x'.repeat(4000);
  const verdict = {
    status: 'blocked',
    results: Array.from({ length: 9 }, (_, index) => (
      { gate: `gate-${index}`, status: 'fail', detail: long, decide: long }
    )),
  };
  const line = failureCause(verdict, 'verify');
  assert.ok(line.length < 200, `stderr line was ${line.length} B: ${line.slice(0, 120)}`);
  assert.ok(!line.includes('xxxx'), 'the findings\' own prose must stay on stdout');
  // Truncation says it truncated: six names and a count, not six names and silence.
  assert.match(line, /gate-0, gate-1, gate-2, gate-3, gate-4, gate-5 \+3 more$/u);
  // Prose is clipped rather than dropped where it is the only cause there is.
  const prose = failureCause({ status: 'blocked', why: long }, 'fixtures');
  assert.ok(prose.length < 260 && prose.endsWith('…'), prose);
});

test('a failing entry is read under whichever key its producer names it with', () => {
  // `results` is verify's and smoke's, `problems` fixtures' and compose's, `blocks` derive's.
  assert.equal(
    failureCause({ status: 'blocked', problems: [{ entity: 'Project', what: 'column no record fills' }] }, 'fixtures'),
    'nocode fixtures blocked · Project',
  );
  assert.equal(
    failureCause({ status: 'refused', code: 'COMPOSE_INVALID' }, 'compose'),
    'nocode compose refused · COMPOSE_INVALID',
  );
  // An entry with no status is a problem by virtue of being in the list; one that says
  // `ok` is not, even when it is sitting in `results` beside the ones that are.
  assert.equal(failureCause({ status: 'blocked', results: [{ gate: 'a', status: 'ok' }] }, 'verify'), null);
});

test('every status a branch exits 1 on is a status this recognises', () => {
  // The list nocode.mjs's branches actually set. A status missing here is a command that
  // fails and says nothing — which is the defect this file closes.
  for (const status of ['blocked', 'fail', 'failed', 'incomplete', 'over', 'refused']) {
    assert.ok(FAILING_STATUSES.has(status), status);
  }
  assert.ok(!FAILING_STATUSES.has('ok') && !FAILING_STATUSES.has('warn'));
});
