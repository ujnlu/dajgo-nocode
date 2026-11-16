import assert from 'node:assert/strict';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import test from 'node:test';

import {
  componentBindingShapeOverrides,
  expandType,
  buildTypePool,
  sharedBindingShapes,
} from '../packages/shared/scripts/binding-shapes.mjs';
import {
  componentRequiredInputs,
  propTypesFromSource,
} from '../packages/shared/scripts/component-required-inputs.mjs';
import { createComponentApiManifest } from '../packages/shared/scripts/component-api.mjs';

const COMPONENTS = path.join(
  path.dirname(fileURLToPath(import.meta.url)),
  '../packages/shared/BusinessComponents',
);
const ENTRIES = [
  { name: 'EntityList', copyRoot: 'core/EntityList', category: 'core' },
  { name: 'EntityForm', copyRoot: 'core/EntityForm', category: 'core' },
];

// The recorded failure: both cards listed the binding `fields`, the batch passed []
// to both, and EntityList threw `fields.map is not a function` in the browser --
// past typecheck, past every pre-browser gate. One name, two incompatible shapes.
test('the same binding name carries its two different shapes', async () => {
  const shared = await sharedBindingShapes(COMPONENTS);
  const overrides = await componentBindingShapeOverrides(COMPONENTS, ENTRIES, shared);

  assert.match(shared.fields.type, /\btitle: string\b/u, 'inherited fields is keyed by role');
  assert.doesNotMatch(shared.fields.type, /\[\]/u, 'inherited fields is not an array');
  assert.match(
    overrides.EntityForm.fields.type,
    /\[\]$/u,
    'EntityForm redeclares fields as an array and the card must say so',
  );
  assert.equal(overrides.EntityList?.fields, undefined, 'EntityList inherits, so it has no override');
});

test('every shared binding a core card advertises has a shape', async () => {
  const shared = await sharedBindingShapes(COMPONENTS);
  const manifest = createComponentApiManifest(['EntityList'], ENTRIES, [], {}, { shared });
  const advertised = manifest.components[0].integration.knownBindings;
  const missing = advertised.filter(
    binding => !shared[binding] && !manifest.components[0].integration.bindingShapes[binding],
  );

  assert.deepEqual(missing, [], `bindings shipped with no shape: ${missing.join(', ')}`);
});

// EntityForm declares `export type EntityFormProps = EntityFormBaseProps & ...` and
// keeps its members in an unexported interface. An interface-only lookup read it as
// having no props at all, so the card fell back to the category's shared bindings --
// which is how it came to advertise the inherited object shape for an array prop.
test('props reached through a type alias are read', async () => {
  const required = await componentRequiredInputs(COMPONENTS, ENTRIES);

  assert.ok(required.EntityForm?.includes('fields'), 'alias-declared props must be discovered');
  assert.ok(required.EntityForm?.includes('values'));
});

// `actions?: BusinessActions<\n TRecord,\n ...>` spans lines. Splitting members on
// newlines cut it at "BusinessActions<" and shipped a truncated type as the answer.
test('a member whose generic argument list spans lines is not cut', async () => {
  const shared = await sharedBindingShapes(COMPONENTS);

  assert.doesNotMatch(shared.actions.type, /<$/u, 'type must not end mid-generic');
  assert.match(shared.actions.type, /onCreate\?/u, 'handlers are the point of the shape');
  assert.match(shared.permissions.type, /canCreate: boolean/u);
  assert.match(shared.state.type, /"loading"/u, 'the state union lists its statuses');
});

// A type parameter left standing reads as a shape the batch cannot write.
test('resolved shapes carry no unbound type parameters', async () => {
  const shared = await sharedBindingShapes(COMPONENTS);
  const leaked = Object.entries(shared)
    .filter(([, member]) => /\bT[A-Z][A-Za-z]*\b/u.test(member.type))
    .map(([name]) => name);

  assert.deepEqual(leaked, [], `unresolved type parameters in: ${leaked.join(', ')}`);
});

// An interface that extends another must render the inherited members too; a field
// definition without `key` and `label` is the half that matters.
test('an extended interface renders its inherited members', () => {
  const pool = buildTypePool([
    'interface Base { readonly key: string; readonly label: string; }',
    'interface Child extends Base { readonly required?: boolean; }',
  ]);

  const rendered = expandType('readonly Child[]', pool);

  assert.match(rendered, /key: string/u);
  assert.match(rendered, /label: string/u);
  assert.match(rendered, /required\?: boolean/u);
});

// The shapes ride inside the components brief part, which has a hard size cap. The
// seven shared shapes are written once for the app; a per-component copy would be
// the same bytes multiplied by the selection.
test('shared shapes are written once and stay small', async () => {
  const shared = await sharedBindingShapes(COMPONENTS);
  const overrides = await componentBindingShapeOverrides(COMPONENTS, ENTRIES, shared);
  const duplicated = Object.entries(overrides).flatMap(([component, card]) =>
    Object.keys(card)
      .filter(prop => shared[prop]?.type === card[prop].type)
      .map(prop => `${component}.${prop}`),
  );

  assert.deepEqual(duplicated, [], `override repeats the shared shape: ${duplicated.join(', ')}`);
  assert.ok(
    JSON.stringify(shared).length < 3000,
    `shared shapes are ${JSON.stringify(shared).length} bytes; they ship in every brief`,
  );
});

test('a component with no readable source degrades to the shared shapes', async () => {
  const shared = await sharedBindingShapes(COMPONENTS);
  const overrides = await componentBindingShapeOverrides(
    COMPONENTS,
    [{ name: 'Missing', copyRoot: 'core/DoesNotExist' }],
    shared,
  );

  assert.deepEqual(overrides, {});
  assert.equal(propTypesFromSource('export const x = 1;', 'Missing').fields, undefined);
});
