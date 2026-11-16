import assert from 'node:assert/strict';
import { readFile } from 'node:fs/promises';
import test from 'node:test';

// A recorded release returned four `Inert button` lines -- a mobile navigation toggle in
// the shell and three hover-styled tiles in a family page. The verdict named the file and
// the tag and nothing else, so the repair phase had to infer both what this check accepts
// and that a tile which was only ever a <button> for its hover styling should stop being
// one. The remedy belongs in the diagnostic, and the rule belongs where the batch reads.
// The verifier imports `typescript`, which this package does not install, so it is read
// rather than executed here; tests/generated-quality-scripts.test.mjs covers it running.

const read = url => readFile(new URL(url, import.meta.url), 'utf8');

test('an inert button reports both repairs, not just the verdict', async () => {
  const verifier = await read('../packages/shared/scripts/verify-generated-app.mjs');
  const remedy = /function inertButtonRemedy\(violations\) \{([\s\S]*?)\n\}/u.exec(verifier)?.[1] ?? '';

  assert.match(remedy, /startsWith\("Inert button in "\)/u, 'the remedy is scoped to this class');
  assert.match(remedy, /onClick\/onKeyDown/u, 'the message must say what executable means');
  assert.match(remedy, /render it as a div\/span/u, 'decoration has a second repair');
  // conciseError keeps 21 lines of this failure, and a long violation list eats them,
  // so the remedy has to be emitted above the violations rather than appended after.
  assert.match(
    verifier,
    /non-functional controls:\\n\$\{\[\.\.\.inertButtonRemedy\(violations\), \.\.\.violations\]/u,
    'the remedy must sit directly under the header, above the violation list',
  );
});

test('the authored-chrome rules require every authored button to be executable', async () => {
  const workflow = await read('../packages/shared/scripts/manus-app-workflow.mjs');
  const rules = /rules: \[([\s\S]*?)\],\n    \},\n  \};/u.exec(workflow)?.[1] ?? '';

  assert.match(rules, /Every button you author must be executable/u);
  assert.match(rules, /navigation toggle/u, 'the shell toggle is the recorded failure');
  assert.match(rules, /only wanted hover styling as a div/u);
});

test('the always-read interaction rules cover a button with no handler at all', async () => {
  const guidance = await read('../references/interaction-integrity.md');

  assert.match(guidance, /A `<button>` carrying no handler at all is inert/u);
  assert.match(guidance, /only for hover styling is decoration and must be a `div`/u);
});

// `values` is the read shape of a record. The brief named the four mutation hooks and
// then described a record as `{ id, values }`, so `values` was the only payload key it
// ever showed -- and four authored pages shipped `create.mutate({ entity, values })`
// against a router whose input is `{ entity, data }`. One release, four TS2353s.
test('the runtime contract publishes each mutation input, not just its hook', async () => {
  const workflow = await read('../packages/shared/scripts/manus-app-workflow.mjs');
  const mutations = /mutations: \{([\s\S]*?)\},\n\s+mutationInput:/u.exec(workflow)?.[1] ?? '';

  assert.match(mutations, /create\.useMutation\(\) -> mutate\(\{ entity: string, data: Record<string, unknown> \}\)/u);
  assert.match(mutations, /update\.useMutation\(\)[\s\S]*?expectedVersion: number/u);
  assert.match(mutations, /transition\.useMutation\(\)[\s\S]*?to: string/u);
  assert.match(mutations, /remove\.useMutation\(\)[\s\S]*?expectedVersion: number/u);
  assert.doesNotMatch(mutations, /values/u, 'the write payload key is never `values`');
});

test('the brief states which key carries a write, because the record shape says values', async () => {
  const workflow = await read('../packages/shared/scripts/manus-app-workflow.mjs');
  const rule = /mutationInput:\n\s+'([^']*)'/u.exec(workflow)?.[1] ?? '';

  assert.match(rule, /under `data`, never `values`/u);
  assert.match(rule, /record\.values/u, 'the contrast is the whole point of the rule');
});

// The router is the authority the typecheck error came from; if it ever renames the
// input, the brief above becomes a confident lie.
test('the published input shapes still match the domain router', async () => {
  const router = await read(
    '../packages/shared/ProviderAdapters/local-sqlite/server/manus-domain/router.ts',
  );

  assert.match(router, /create: (?:public|business)Procedure\n\s+\.input\(entityInput\.extend\(\{ data: z\.record\(/u);
  assert.match(router, /update: (?:public|business)Procedure[\s\S]*?recordInput\.extend\(\{\n\s+data: z\.record\(/u);
});

// Same failure as the mutation payload, one line further down the same contract: the
// brief described the read shape in prose that parses as a property access, four
// slices wrote `row.values`, and the first component to read a field threw
// `Cannot read properties of undefined` on a blank page.
test('the runtime contract publishes how a row becomes a record', async () => {
  const workflow = await read('../packages/shared/scripts/manus-app-workflow.mjs');
  const shape = /recordShape:\n\s+'([\s\S]*?)',\n/u.exec(workflow)?.[1] ?? '';

  assert.match(shape, /\(\{ id, version, createdAt, updatedAt, \.\.\.values \}\)/u);
  assert.match(shape, /There is no row\.values to read/u);
  // The destructuring alone does not typecheck: a rest spread of the row is
  // Record<string, unknown>, which is not assignable to BusinessValue.
  assert.match(shape, /values as BusinessRecord\["values"\]/u);
  assert.match(shape, /not assignable to BusinessValue/u);
  // The narrowing of the bag and the forbidden assertion over the array are one
  // sentence apart; stated without the contrast they read as the same instruction.
  assert.match(shape, /not `as BusinessRecord\[\]` over the array/u);
  assert.match(
    shape,
    /passing the whole row as values renders id, version and timestamps as business columns/u,
    'both wrong repairs have to be named, or the second one replaces the first',
  );
});
