import test from 'node:test';
import assert from 'node:assert/strict';
import { readFile } from 'node:fs/promises';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { delegatesTo, pageGuardGaps } from '../scripts/capability-coverage.mjs';

const here = path.dirname(fileURLToPath(import.meta.url));

// `scaffold` rewrites `pages/views/<id>.tsx` on every run, so an author who wants the file
// back writes the bespoke part beside it and delegates — the shape
// references/changing-generated-code.md produces. Reading only those three lines reports
// guards that are one file away as absent, and the repair it then asks for (a `ReadGate`
// in the delegating file) guards nothing the delegate had not already guarded.
test('a page whose whole body is one bare element names what it delegates to', () => {
  assert.deepEqual(
    delegatesTo("import RoleConsole from '@/pages/RoleConsole';\n"
      + 'export default function View() { return <RoleConsole />; }'),
    { component: 'RoleConsole', specifier: '@/pages/RoleConsole' },
  );
});

// Narrow on purpose, and each of these is a page doing something of its own.
test('anything short of a bare unconditional delegation is read as the page itself', () => {
  const cases = {
    'the generated pass-through': "import { ViewRenderer } from '@/view-renderer/ViewRenderer';\n"
      + 'export default function View() { return <ViewRenderer view={view} />; }',
    'a delegation carrying props': "import X from '@/pages/X';\n"
      + 'export default function View() { return <X view={view} />; }',
    'one branch of two': "import X from '@/pages/X';\n"
      + 'export default function View() { if (a) return <Hero />; return <X />; }',
    'a page of its own': 'export default function View() { return <div><h1>hi</h1></div>; }',
    'a component it never imported': 'export default function View() { return <RoleConsole />; }',
  };
  for (const [shape, source] of Object.entries(cases)) {
    assert.equal(delegatesTo(source), null, shape);
  }
});

// The guards themselves are still read the way they always were — this only changes *which
// file* is read. A delegate missing one half reports that half, on its own name.
test('the delegate is judged by the same rule, and a missing half still reports', () => {
  const guarded = `
import { ReadGate, navigationRolesFor, useActor, viewReachableBy } from '@/business';
export default function RoleConsole() {
  const { role, visibleViewIds } = useActor();
  if (!viewReachableBy('role-management', role, navigationRolesFor('role-management'), visibleViewIds)) {
    return <div role="alert">当前角色无权查看此页面。</div>;
  }
  return <ReadGate entity="Role"><div /></ReadGate>;
}`;
  assert.deepEqual(pageGuardGaps([{ file: 'client/src/pages/RoleConsole.tsx', source: guarded }]), []);
  const noRoute = guarded.replace(/  if \(!viewReachableBy[\s\S]*?\n  \}\n/u, '');
  const gaps = pageGuardGaps([{ file: 'client/src/pages/RoleConsole.tsx', source: noRoute }]);
  assert.deepEqual(gaps.map(gap => gap.unguarded), [['route access']],
    'the half that is really missing, and only it');
});

// The wiring: `readPageSources` has to follow the delegation, or `delegatesTo` answers a
// question nobody asks — the same way `localPartSources` matched an idiom this template
// never writes and went unreached for as long as it existed.
test('verify follows the delegation when it collects page sources', async () => {
  const source = await readFile(path.join(here, '..', 'scripts/verify.mjs'), 'utf8');
  assert.match(source, /const delegation = delegatesTo\(page\.source\)/u);
  assert.match(source, /pages\.set\(target \+ extension/u,
    'the delegate replaces the delegating file rather than joining it — reporting a '
    + 'three-line pass-through as a guarded page is the false green this closes');
  assert.match(source, /function resolveModule\(from, specifier\)/u);
});

// Both halves of the response resolve the page the same way, or they contradict each other
// on one file. Measured on a delivered console: `capabilities` passed (it followed the
// delegation) while `projection` reinstated 28 findings against the three-line file that
// delegates — the two answers were about different files.
test('the waiver split follows the delegation too, not only the guard report', async () => {
  const source = await readFile(path.join(here, '..', 'scripts/verify.mjs'), 'utf8');
  assert.match(source, /const source = await renderedSourceOf\(appRoot, file\)/u,
    'handAuthoredPages reads the source that actually renders the page');
  assert.match(source, /async function renderedSourceOf\(appRoot, file\)/u);
  const split = source.slice(source.indexOf('async function handAuthoredPages'),
    source.indexOf('export async function splitWaivedGates'));
  assert.doesNotMatch(split, /readFile\(path\.join\(appRoot, file\), 'utf8'\)/u,
    'reading the delegating file directly is the shape this closes');
});
