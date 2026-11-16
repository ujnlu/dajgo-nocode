import test from 'node:test';
import assert from 'node:assert/strict';
import { readFile } from 'node:fs/promises';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { pageGuardGaps, UNGUARDED_FIX } from '../scripts/capability-coverage.mjs';
import { omitRepeatedRationale } from '../scripts/verify.mjs';

const here = path.dirname(fileURLToPath(import.meta.url));
const page = body => `export default function Page() {\n${body}\n}\n`;

// Measured on a delivered run: six hand-authored pages under `pages/views`, and the
// response carried the same 1,647-byte repair paragraph six times — 9,882 bytes arguing
// about the mechanism, none of it about any one of the six files. That is the defect
// `summariseWaived` and `omitRepeatedRationale` each closed once already on this same
// response, arriving a third time through a different door. The per-entry `why` is the
// half that changes and it stays per entry.
test('the repair is said once for the report, not once per page', () => {
  const files = ['a', 'b', 'c', 'd', 'e', 'f'];
  const gaps = pageGuardGaps(files.map(name => (
    { file: `client/src/pages/views/${name}.tsx`, source: page('return <main />;') }
  )));
  assert.equal(gaps.length, 6);
  for (const gap of gaps) {
    assert.equal('fix' in gap, false, 'the fixed paragraph must not ride on the entry');
    assert.match(gap.why, new RegExp(`^${gap.file}`, 'u'), 'the entry still names its own file');
  }
  // The property, stated as bytes: adding pages adds only what differs between them.
  const bytes = list => list.reduce((total, gap) => total + Buffer.byteLength(gap.why), 0);
  const one = pageGuardGaps([{ file: 'client/src/pages/views/a.tsx', source: page('return <main />;') }]);
  assert.ok(bytes(gaps) - bytes(one) < 6 * Buffer.byteLength(UNGUARDED_FIX),
    'five more pages must not cost five more copies of the paragraph');
});

// `neither X nor Y` was written for the common case — a bespoke page drops both gates at
// once — and printed `checks neither route access` for `plate-search.tsx`, which had one.
test('a page missing one half is described in the singular', () => {
  const [both] = pageGuardGaps([{ file: 'a.tsx', source: page('return <main />;') }]);
  assert.match(both.why, /checks neither route access nor entity read access\./u);
  const [half] = pageGuardGaps([{
    file: 'b.tsx',
    source: page('if (!viewReachableBy(id, role, roles, visible)) return <D />;\nreturn <Hero />;'),
  }]);
  assert.deepEqual(half.unguarded, ['entity read access']);
  assert.match(half.why, /does not check entity read access\./u);
  assert.doesNotMatch(half.why, /neither/u);
});

// The paragraph tells an author to refuse the route "the way `ViewRenderer` does" and then
// rejects the shape `ViewRenderer` is written in — `!loading && !viewReachableBy(…)`,
// which `refusesExactly` refuses on purpose. An author who opens the file it points at
// copies the one line the check will not accept, so the difference is named where the
// instruction is.
test('the repair does not send its reader at a line the rule rejects', () => {
  assert.match(UNGUARDED_FIX, /!loading && !viewReachableBy/u,
    'the rejected conjunct is named rather than left to be discovered');
  assert.match(UNGUARDED_FIX, /refuses first and waits after/u, 'and what to write instead');
});

// Fixed prose repeated across *runs* is the same cost as fixed prose repeated across
// entries, and the ledger already exists for it. Keyed on its own so a first hand-authored
// page appearing on round four is still explained.
test('the repair is trimmed on a later run, and only after it has been said', () => {
  const verdict = () => ({
    status: 'warn',
    capabilities: { status: 'warn', unguarded: [{ file: 'a.tsx', why: 'a.tsx is hand-authored' }], unguardedFix: UNGUARDED_FIX },
  });
  const first = omitRepeatedRationale(verdict(), []);
  assert.equal(first.verdict.capabilities.unguardedFix, UNGUARDED_FIX);
  const second = omitRepeatedRationale(verdict(), first.said);
  assert.match(second.verdict.capabilities.unguardedFix, /said once per app root/u);
  assert.deepEqual(second.verdict.capabilities.unguarded, verdict().capabilities.unguarded,
    'the per-file entries are the actionable half and are never trimmed');
  // Not folded into `capabilities:why`: a report whose first bespoke page arrives late.
  const late = omitRepeatedRationale(verdict(), ['capabilities:why']);
  assert.equal(late.verdict.capabilities.unguardedFix, UNGUARDED_FIX);
});

test('verify carries the paragraph once on the block', async () => {
  const source = await readFile(path.join(here, '..', 'scripts/verify.mjs'), 'utf8');
  assert.match(source, /unguarded, unguardedFix: UNGUARDED_FIX/u);
});

// The loop this report describes — author six pages, then repair six findings — is one the
// authoring guidance can spend four lines avoiding, and it named neither guard.
test('the authoring guidance states the shape it will be judged by', async () => {
  const doc = await readFile(path.join(here, '..', 'references/changing-generated-code.md'), 'utf8');
  for (const name of ['viewReachableBy', 'navigationRolesFor', 'useActor', 'ReadGate']) {
    assert.match(doc, new RegExp(`\\b${name}\\b`, 'u'), `the guidance never names ${name}`);
  }
  assert.match(doc, /!loading && !viewReachableBy/u,
    'the one shape a careful author copies from ViewRenderer and is then reported for');
});
