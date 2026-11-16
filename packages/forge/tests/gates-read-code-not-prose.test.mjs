import assert from 'node:assert/strict';
import test from 'node:test';
import { mkdir, mkdtemp, writeFile } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import path from 'node:path';

import { coverageGate, markerGate, withoutComments } from '../scripts/stages.mjs';

// Four gates in `stages.mjs` found their evidence with `grep`, and a comment is evidence
// to `grep`.
//
// `markerGate` fails when no file in `client/src` carries `data-view-id` — "the state it
// exists to catch", in its own words. A page whose only mention of it is the sentence
// 「this page used to wrap itself in <ViewRoot viewId="x">」 satisfied it. `coverageGate`
// reads quoted lowercase strings and called a View covered because its id appeared inside
// a sentence.
//
// Third time in this repository: `extractRegistryKinds` matched the wrong quote style and
// reported an empty registry across 416 packs, and a nested-button scan added the same
// week was blinded by the comment written beside its own fix. A check that cannot fail is
// worse than an absent one — the report counts it as checked.

const CONTRACT = {
  app: {
    entities: [{ name: 'Expense', label: '支出', primaryField: 'title', fields: [] }],
    views: [{ id: 'expenses', type: 'EntityList', title: '费用', entity: 'Expense' }],
    roles: { roles: { admin: { access: '*' } } },
  },
};

async function app(pages) {
  const root = await mkdtemp(path.join(tmpdir(), 'forge-prose-gate-'));
  await mkdir(path.join(root, 'industry'), { recursive: true });
  await mkdir(path.join(root, 'client/src/pages'), { recursive: true });
  await writeFile(path.join(root, 'industry/final-app-definition.json'), JSON.stringify(CONTRACT));
  for (const [name, source] of Object.entries(pages)) {
    await writeFile(path.join(root, 'client/src/pages', name), source);
  }
  return root;
}

test('a comment is not a marker', async () => {
  const prose = await app({
    'Expenses.tsx': [
      '// This page used to wrap itself in <ViewRoot viewId="expenses"> from @/business,',
      '// which emits data-view-id. It does not any more.',
      'export default function Expenses() { return <div>nothing</div>; }',
    ].join('\n'),
  });
  const result = await markerGate(prose);
  assert.equal(result.status, 'fail');
  assert.match(result.detail, /no data-view-id in any authored file/u);
});

test('and a real one still is', async () => {
  const real = await app({
    'Expenses.tsx': [
      "import { ViewRoot } from '@/business';",
      'export default function Expenses() {',
      '  return <ViewRoot viewId="expenses">rows</ViewRoot>;',
      '}',
    ].join('\n'),
  });
  const result = await markerGate(real);
  assert.notEqual(result.status, 'fail');
  assert.equal(result.files['data-view-id'], 1);
});

test('a View id written into a sentence is not a page that renders it', async () => {
  const prose = await app({
    'Expenses.tsx': [
      "// The 'expenses' View is routed elsewhere; this file is a stub.",
      'export default function Stub() { return null; }',
    ].join('\n'),
  });
  const result = await coverageGate(prose);
  assert.equal(result.status, 'fail');
  assert.deepEqual(result.unrouted, ['expenses']);
});

test('and the id in the code that renders it still counts', async () => {
  const real = await app({
    'Expenses.tsx': [
      "import { ViewRoot } from '@/business';",
      "export default function Expenses() { return <ViewRoot viewId={'expenses'}>rows</ViewRoot>; }",
    ].join('\n'),
  });
  assert.equal((await coverageGate(real)).status, 'pass');
});

// The strip itself: comments go, strings stay. Two of the callers are looking for a
// string — a View id, an import specifier — so blanking those would trade one blind gate
// for another.
test('comments are blanked and strings survive', () => {
  const source = [
    "const a = 'keep-me'; // drop 'this-one'",
    '/* and drop "this" too */',
    'const b = "keep-this";',
  ].join('\n');
  const stripped = withoutComments(source);
  assert.match(stripped, /'keep-me'/u);
  assert.match(stripped, /"keep-this"/u);
  assert.doesNotMatch(stripped, /this-one/u);
  assert.doesNotMatch(stripped, /drop/u);
  // Offsets and line numbers are preserved, so anything reporting a position still can.
  assert.equal(stripped.split('\n').length, source.split('\n').length);
  assert.equal(stripped.length, source.length);
});

test('an apostrophe in prose does not swallow the code after it', () => {
  // The strip walks strings so it can skip them, and a comment is blanked before that
  // ever applies — otherwise a `don't` in a sentence opens a string that runs to the next
  // quote in the file, taking real code with it.
  const source = [
    "// A View that doesn't render its own root is reported by markerGate.",
    'const marker = "data-view-id";',
  ].join('\n');
  assert.match(withoutComments(source), /"data-view-id"/u);
});

// The other half of the same gate, and the reason it excludes one directory: `@/business`
// is where all four markers are *defined*, so counting it made the gate pass on an app
// with no pages at all. `forge.test.mjs` used to assert this by matching the string
// `--exclude-dir=business` in the source — a `grep` flag, which stopped existing when the
// gate stopped grepping. Asserted here as behaviour instead.
test('the layer that defines the markers does not count as a page that uses them', async () => {
  const root = await mkdtemp(path.join(tmpdir(), 'forge-prose-gate-'));
  await mkdir(path.join(root, 'industry'), { recursive: true });
  await mkdir(path.join(root, 'client/src/business'), { recursive: true });
  await mkdir(path.join(root, 'client/src/pages'), { recursive: true });
  await writeFile(path.join(root, 'industry/final-app-definition.json'), JSON.stringify(CONTRACT));
  await writeFile(path.join(root, 'client/src/business/index.tsx'),
    'export function ViewRoot({ viewId, children }) { return <div data-view-id={viewId}>{children}</div>; }');
  await writeFile(path.join(root, 'client/src/pages/Expenses.tsx'),
    'export default function Expenses() { return <div>nothing</div>; }');

  const result = await markerGate(root);
  assert.equal(result.status, 'fail');
  assert.match(result.detail, /no data-view-id in any authored file/u);
});
