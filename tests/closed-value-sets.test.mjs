import assert from 'node:assert/strict';
import { readFile } from 'node:fs/promises';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import test from 'node:test';

import {
  appearanceKnobShapes,
  appearanceKnobShapesFromContracts,
  buildTypePool,
  componentBindingShapeOverrides,
  isValueSetAlias,
  sharedBindingShapes,
} from '../packages/shared/scripts/binding-shapes.mjs';
import { createComponentApiManifest } from '../packages/shared/scripts/component-api.mjs';

// The recorded failure, build 1.64.0+ba8b7920820c: `complete-release` failed
// `repair-typecheck` on four family slices at once -- `radius: "soft"`,
// `elevation: "raised"`, `id` inside an `actions` object literal, and a hand-rolled
// `FormField[]` against `readonly CoreEditableFieldDefinition[]`. Every one of them
// is a closed set of values the card either mis-stated or never printed.

const COMPONENTS = path.join(
  path.dirname(fileURLToPath(import.meta.url)),
  '../packages/shared/BusinessComponents',
);

// A type-parameter constraint is not a heritage clause. Reading the header as one
// string made BusinessActions extend BusinessRecord, and the card told the batch to
// pass `id` -- TS2353, against a type that has four optional callbacks and nothing
// else.
test('a constrained type parameter is not a base interface', () => {
  const pool = buildTypePool([
    `export interface Record { readonly id: string; readonly values: unknown }`,
    `export interface Actions<TRecord extends Record = Record> { readonly onCreate?: () => void }`,
  ]);

  assert.deepEqual(Object.keys(pool.interfaces.Actions), ['onCreate']);
});

test('a real heritage clause is still merged', () => {
  const pool = buildTypePool([
    `export interface Base { readonly key: string }`,
    `export interface Field<TValue extends string = string> extends Base { readonly required?: boolean }`,
  ]);

  assert.deepEqual(Object.keys(pool.interfaces.Field), ['key', 'required']);
});

test('a parameter default that is a function type does not swallow the heritage clause', () => {
  const pool = buildTypePool([
    `export interface Base { readonly key: string }`,
    `export interface Cell<TFormat = (value: string) => string> extends Base { readonly format?: TFormat }`,
  ]);

  assert.deepEqual(Object.keys(pool.interfaces.Cell), ['key', 'format']);
});

test('the shared card advertises the seven props BusinessComponentProps declares', async () => {
  const shared = await sharedBindingShapes(COMPONENTS);

  assert.deepEqual(Object.keys(shared), [
    'records',
    'fields',
    'actions',
    'permissions',
    'state',
    'labels',
    'appearance',
  ]);
  assert.doesNotMatch(shared.actions.type, /\bid\b/u, 'actions never took an id');
  // `values` is legal deeper in, as the onUpdate payload's own member; what it may
  // not be is a member of actions itself, which is what the batch wrote.
  assert.match(shared.actions.type, /^\{ onCreate\?:/u, 'the first member is a callback');
});

// A closed set left as a name reads as "some type". The batch answered
// `type?: CoreEditableFieldType` with its own `FormField` carrying `type: string`.
test('a value set is inlined wherever it appears in a shape', async () => {
  const shared = await sharedBindingShapes(COMPONENTS);
  const overrides = await componentBindingShapeOverrides(
    COMPONENTS,
    [{ name: 'EntityForm', copyRoot: 'core/EntityForm', category: 'core' }],
    shared,
  );
  const fields = overrides.EntityForm.fields.type;

  assert.match(fields, /type\?: "string" \| "number" \| "boolean"/u);
  assert.match(fields, /inputKind\?: "text" \| "email"/u);
  assert.doesNotMatch(fields, /CoreEditableFieldType|CoreEditableInputKind/u);
  assert.doesNotMatch(fields, /\?: \| "/u, 'a multi-line union keeps no leading pipe');
});

test('only a closed set of literals counts as one', () => {
  assert.equal(isValueSetAlias('"a" | "b"'), true);
  assert.equal(isValueSetAlias('| "a" | "b" | "c"'), true);
  assert.equal(isValueSetAlias('string'), false, 'a single member is a rename, not a set');
  assert.equal(isValueSetAlias('"a" | Something'), false);
  assert.equal(
    isValueSetAlias('{ readonly status: "ready" } | { readonly status: "loading" }'),
    false,
    'an object union is a shape, not a vocabulary',
  );
});

// 526 characters of BusinessAppearance never fit the per-card size cap, so every card
// shipped `BusinessAppearance<...>` and the batch had no legal radius in context but
// the theme flag's.
test('the appearance knobs are published with their values', async () => {
  const knobs = await appearanceKnobShapes(COMPONENTS);

  assert.deepEqual(knobs.radius.type, '"none" | "small" | "medium" | "large"');
  assert.deepEqual(knobs.elevation.type, '"none" | "subtle" | "overlay"');
  for (const knob of [
    'width',
    'density',
    'surface',
    'radius',
    'elevation',
    'emphasis',
    'imageTreatment',
    'detailPresentation',
    'mobilePresentation',
  ]) {
    assert.match(knobs[knob].type, /^"/u, `${knob} must print its values`);
  }
});

test('the invented values are not in the vocabulary the batch is handed', async () => {
  const knobs = await appearanceKnobShapes(COMPONENTS);
  const vocabulary = JSON.stringify(knobs);

  assert.doesNotMatch(vocabulary, /"soft"/u);
  assert.doesNotMatch(vocabulary, /"raised"/u);
});

// variant and classNames differ per component and are already on the component's own
// card; repeating them here would print `variant?: string` and contradict it.
test('the per-component half of appearance stays on the component card', async () => {
  const knobs = await appearanceKnobShapes(COMPONENTS);

  assert.equal(knobs.variant, undefined);
  assert.equal(knobs.classNames, undefined);

  const shared = await sharedBindingShapes(COMPONENTS);
  const overrides = await componentBindingShapeOverrides(
    COMPONENTS,
    [{ name: 'EntityList', copyRoot: 'core/EntityList', category: 'core' }],
    shared,
  );

  assert.match(overrides.EntityList.appearance.type, /'table' \| 'compact' \| 'cards'/u);
});

test('one copy of the vocabulary costs less than one card of it', async () => {
  const knobs = await appearanceKnobShapes(COMPONENTS);

  assert.ok(
    JSON.stringify(knobs).length < 1_100,
    'the whole point is that it ships once and stays small',
  );
});

test('the appearance shape reaches the manifest with the rule that reads it', () => {
  const manifest = createComponentApiManifest(
    ['EntityList'],
    [{ name: 'EntityList', copyRoot: 'core/EntityList', category: 'core' }],
    [],
    {},
    {
      shared: { records: { optional: false, type: 'readonly BusinessRecord[]' } },
      appearance: appearanceKnobShapesFromContracts([
        'export interface BusinessAppearance<TVariant extends string = string> { readonly variant?: TVariant; readonly radius?: "none" | "small" | "medium" | "large"; }',
      ]),
      overrides: {},
    },
  );

  assert.deepEqual(manifest.appearanceShape.radius.type, '"none" | "small" | "medium" | "large"');
  assert.match(manifest.appearanceUsage, /closed set/u);
  assert.match(manifest.appearanceUsage, /propose-visual/u, 'name the vocabulary it is not');
});

// A visual-refinement batch is handed no data bindings on purpose -- and it is the
// batch that writes appearance, so withholding the knobs from it withheld them from
// exactly the run that failed.
test('a visual-refinement batch is handed the appearance vocabulary too', async () => {
  const source = await readFile(
    path.join(
      path.dirname(fileURLToPath(import.meta.url)),
      '../packages/shared/scripts/manus-app-workflow.mjs',
    ),
    'utf8',
  );
  const start = source.indexOf('componentBindingShapes: visualOnlyBatch');
  assert.notEqual(start, -1, 'the brief block moved; update this test');
  const block = source.slice(start, source.indexOf('runtimeApi: briefRuntimeApi', start));
  const [visual, implementation] = block.split('      : {');

  assert.match(visual, /appearance: componentApi\?\.appearanceShape/u);
  assert.match(implementation, /appearance: componentApi\?\.appearanceShape/u);
  assert.doesNotMatch(visual, /shared: componentApi/u, 'a visual batch rewires no bindings');
});
