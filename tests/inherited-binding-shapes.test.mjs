import assert from 'node:assert/strict';
import { readFile } from 'node:fs/promises';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import test from 'node:test';

import {
  componentBindingShapeOverrides,
  sharedBindingShapes,
} from '../packages/shared/scripts/binding-shapes.mjs';
import { createComponentApiManifest } from '../packages/shared/scripts/component-api.mjs';
import { BRIEF_PARTS } from '../packages/shared/scripts/manus-app-workflow.mjs';

// The recorded failure, build 1.64.0+b85c82d93b18: an ai-authored family slice wrote
// `fields={{ primary: ... }}` at every comment surface and typecheck answered TS2353
// twelve times -- `primary` is not a key of a closed literal whose keys are
// declared/title/value/status/... The batch had no way to know: CommentsView declares
// only `appearance` of its own and inherits records/fields/state/labels from
// BatchBContentProps in core/shared, so its card named no binding at all. The batch
// fell through to contractSearch, once per leased component, and that grep shows the
// same `extends` clause rather than the base it names.

const COMPONENTS = path.join(
  path.dirname(fileURLToPath(import.meta.url)),
  '../packages/shared/BusinessComponents',
);
const INHERITING = [
  { name: 'CommentsView', copyRoot: 'core/CommentsView', category: 'core' },
  { name: 'GalleryView', copyRoot: 'core/GalleryView', category: 'core' },
];

async function cards(entries = INHERITING) {
  const shared = await sharedBindingShapes(COMPONENTS);
  return { shared, overrides: await componentBindingShapeOverrides(COMPONENTS, entries, shared) };
}

test('a component that inherits its bindings still ships their shapes', async () => {
  const { overrides } = await cards();

  for (const name of ['CommentsView', 'GalleryView']) {
    assert.ok(overrides[name]?.fields, `${name} ships no fields shape`);
    assert.ok(overrides[name]?.records, `${name} ships no records shape`);
  }
});

test('the fields shape names the keys the component accepts and no others', async () => {
  const { overrides } = await cards();
  const fields = overrides.CommentsView.fields.type;

  assert.match(fields, /\btitle: string\b/u, 'title is the one required role');
  assert.match(fields, /\bdeclared\?:/u);
  assert.match(fields, /\bstatus\?:/u);
  assert.doesNotMatch(fields, /\bprimary\b/u, 'the key a recorded run invented is not one');
});

// TS2322 in the same run: records was authored as `{ id: string; values: unknown }[]`.
test('the records shape says what a record holds', async () => {
  const { overrides } = await cards();

  assert.match(overrides.CommentsView.records.type, /id: string/u);
  assert.match(overrides.CommentsView.records.type, /values: Readonly<Record<string, /u);
});

// A prop the component inherits unchanged stays in sharedBindingShapes; repeating it
// on 36 cards is the same bytes multiplied by the lease.
test('inherited props identical to the shared contract are not copied onto the card', async () => {
  const { shared, overrides } = await cards();
  const copied = Object.entries(overrides).flatMap(([name, card]) =>
    Object.keys(card)
      .filter(prop => shared[prop]?.type === card[prop].type)
      .map(prop => `${name}.${prop}`),
  );

  assert.deepEqual(copied, []);
  assert.ok(
    JSON.stringify(overrides.CommentsView).length < 1200,
    'a card rides inside a 16 KiB brief part',
  );
});

test('the manifest card carries the resolved shapes', async () => {
  const entries = JSON.parse(
    await readFile(path.join(COMPONENTS, 'registry/catalog.json'), 'utf8'),
  );
  const shared = await sharedBindingShapes(COMPONENTS);
  const manifest = createComponentApiManifest(
    ['CommentsView'],
    entries,
    [],
    {},
    { shared, overrides: await componentBindingShapeOverrides(COMPONENTS, entries.filter(
      entry => entry.name === 'CommentsView',
    ), shared) },
  );
  const card = manifest.components[0];
  const unshaped = card.integration.knownBindings.filter(
    binding => !card.integration.bindingShapes[binding] && !shared[binding],
  );

  assert.deepEqual(unshaped, [], `bindings shipped as a bare name: ${unshaped.join(', ')}`);
  assert.match(card.integration.bindingShapes.fields.type, /title: string/u);
});

// The shapes existed in component-api.json all along; the batch brief dropped them
// and shipped knownBindings -- names with no types -- which is what sent the batch
// to grep in the first place.
test('the brief has a home for the shapes, so they cannot be dropped in transit', () => {
  const componentsPart = BRIEF_PARTS.find(part => part.name === 'components');

  assert.ok(componentsPart.keys.includes('componentBindingShapes'));
});

test('the compact card the batch reads carries the shapes, not just the names', async () => {
  const source = await readFile(
    path.join(path.dirname(fileURLToPath(import.meta.url)),
      '../packages/shared/scripts/manus-app-workflow.mjs'),
    'utf8',
  );
  const start = source.indexOf('const compactComponentApi =');
  assert.notEqual(start, -1, 'compactComponentApi moved; update this test');
  const card = source.slice(start, source.indexOf('const componentApiByName', start));

  assert.match(card, /bindingShapes: component\.integration\.bindingShapes/u);
});
