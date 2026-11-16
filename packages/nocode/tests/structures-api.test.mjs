import test from 'node:test';
import assert from 'node:assert/strict';
import { createRequire } from 'node:module';
import { readFile } from 'node:fs/promises';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { tsxRuntimeTypeScript } from './paths.mjs';
import {
  STRUCTURES_MARKER, moduleApi, structuresSection, withStructuresSection,
} from '../scripts/structures-api.mjs';

const here = path.dirname(fileURLToPath(import.meta.url));

// 这个包没有自己的 typescript，被测的抽取逻辑跑在生成应用里——工具链就从那儿来，只认
// `NOCODE_TSX_RUNTIME`。原先写的是 `createRequire(import.meta.url)('typescript')`：那会沿目
// 录树往上走，捡到一棵这个包并不拥有的 node_modules，于是同一份代码跑绿还是跑跳全看运气。
// 抽取类判据跳过而不是空过；下面那条接线判据不跳，所以 `structuresApi` 一旦没人调仍然报红。
const ts = tsxRuntimeTypeScript();
const skip = ts ? false : 'no `typescript` resolvable from this repo; the extraction runs '
  + 'against the generated app, which has one';
const parse = source => ts.createSourceFile('m.tsx', source, ts.ScriptTarget.Latest, true);

// The brief this skill inherits ends its API section with "There is no `EmptyState` here
// … compositions are yours". True of dajgo-forge; this app ships `empty-state.tsx` and
// thirty others. A run that believes it hand-rolls them — which `nocode verify` reports as
// `missing empty state` and `create form not in an overlay` — or reads the sources, ~50k
// tokens of files whose own headers say not to.
test('components are printed as the JSX an author would write, with their props', { skip }, () => {
  const entries = moduleApi(ts, parse(`
export function EmptyState({ entity, reason, compact }: { entity?: string; reason?: string; compact?: boolean }) {}
export const StatusChip = ({ state, count }: { state: string; count?: number }) => null;
export function statusTone(value) {}
export const PRIMARY_ACTION = 'x';
function NotExported({ a }: { a: string }) {}
`));
  assert.deepEqual(entries, [
    { component: 'EmptyState', props: 'entity? reason? compact?' },
    { component: 'StatusChip', props: 'state count?' },
    { helper: 'statusTone' },
    { value: 'PRIMARY_ACTION' },
  ]);
});

// The component this table most has to be right about: it is the create/update overlay
// every authored list needs, and its props were guessed at as `view` and an `onSubmit`
// taking values in this very session. It takes neither, and the guess cost three
// typecheck rounds — the exact question this table exists to answer.
test('a named props type declared beside the component is followed', { skip }, () => {
  const entries = moduleApi(ts, parse(`
export type RecordFormDialogProps = {
  readonly entity: string;
  readonly mode: 'create' | 'update';
  readonly fields: readonly unknown[];
  readonly onSubmit?: () => void;
};
export function RecordFormDialog({ entity, mode, fields }: RecordFormDialogProps) {}
`));
  assert.deepEqual(entries, [{ component: 'RecordFormDialog', props: 'entity mode fields onSubmit?' }]);
});

// An unresolvable type is `…` rather than a guess: a wrong prop list is worse than an
// honest gap, because the gap sends a reader to the file and the guess does not.
test('a props type this cannot resolve is left as an ellipsis', { skip }, () => {
  const entries = moduleApi(ts, parse('export function X(props: SomeImportedProps) {}'));
  assert.deepEqual(entries, [{ component: 'X', props: '…' }]);
});

test('the section names the three an authored page cannot do without', () => {
  const body = structuresSection([{ id: 'empty-state', entries: [{ component: 'EmptyState', props: 'entity?' }] }]);
  for (const named of ['EmptyState', 'RecordFormDialog', 'pick(', 'data-empty-state']) {
    assert.ok(body.includes(named), `${named} has to be named outright`);
  }
  assert.match(body, /@\/components\/structures\/empty-state/u);
});

// `scaffold --restart` and `redomain` both rewrite the brief and run this again. Three
// stacked copies of the table is the cost it exists to remove, paid three times.
test('a second scaffold replaces the section rather than stacking another', () => {
  const brief = '# brief\n\nbody text\n';
  const once = withStructuresSection(brief, 'FIRST\n');
  const twice = withStructuresSection(once, 'SECOND\n');
  assert.equal((twice.match(new RegExp(STRUCTURES_MARKER, 'gu')) ?? []).length, 2);
  assert.ok(twice.includes('SECOND'));
  assert.ok(!twice.includes('FIRST'));
  assert.ok(twice.startsWith('# brief\n\nbody text'), 'the brief itself is untouched');
});

// The extraction is only worth having if `scaffold` calls it. `localPartSources` matched an
// idiom this template never writes and went unreached for as long as it existed; a table
// nothing appends is the same shape of nothing.
test('scaffold appends it to the brief and reports what it wrote', async () => {
  const source = await readFile(path.join(here, '..', 'scripts/scaffold.mjs'), 'utf8');
  assert.match(source, /const structures = await appendStructuresApi\(root, appRoot\)/u);
  assert.match(source, /structuresApi: structures/u, 'the result has to name it or nobody reads it');
  assert.match(source, /withStructuresSection\(brief, body\)/u,
    'spliced between markers, so a restart replaces the table instead of stacking one');
});
