import assert from 'node:assert/strict';
import { readFile } from 'node:fs/promises';
import path from 'node:path';
import test from 'node:test';
import { createComponentApiManifest } from '../packages/shared/scripts/component-api.mjs';
import {
  componentRequiredInputs,
  requiredInputsFromSource,
} from '../packages/shared/scripts/component-required-inputs.mjs';

const COMPONENTS_ROOT = path.resolve(
  import.meta.dirname,
  '../packages/shared/BusinessComponents',
);

async function catalog() {
  return JSON.parse(await readFile(path.join(COMPONENTS_ROOT, 'registry/catalog.json'), 'utf8'));
}

// A generic extends clause carries its own braces, and the members inside it belong
// to the type argument, not to the component.
test('required props come from the interface body, not its type arguments', () => {
  const source = `export interface EntityDetailProps
  extends BusinessComponentProps<
    BusinessRecord,
    { readonly title: string; readonly status?: string }
  > {
  readonly fieldDefinitions: readonly CoreFieldDefinition[];
  readonly optionLabels?: Readonly<Record<string, string>>;
  readonly appearance?: EntityDetailAppearance;
}`;

  assert.deepEqual(requiredInputsFromSource(source, 'EntityDetail'), ['fieldDefinitions']);
});

test('a component with no props interface contributes nothing', () => {
  assert.deepEqual(requiredInputsFromSource('export function X() { return null; }', 'X'), []);
});

// The recorded crash: the card listed only the category's shared bindings, the slice
// followed it exactly, and EntityDetail called .map on an undefined fieldDefinitions.
test('the API card carries every prop the component actually requires', async () => {
  const entries = await catalog();
  const selected = ['EntityList', 'EntityDetail', 'GalleryView', 'EntityForm'];
  const required = await componentRequiredInputs(
    COMPONENTS_ROOT,
    entries.filter(entry => selected.includes(entry.name)),
  );
  const manifest = createComponentApiManifest(selected, entries, [], required);
  const card = manifest.components.find(component => component.name === 'EntityDetail');

  assert.ok(card.integration.knownBindings.includes('fieldDefinitions'));
  assert.ok(card.inputs.component.includes('fieldDefinitions'));
});

// The card is allowed to be incomplete; hiding the bounded way to resolve that is
// what leaves a repair turn with nothing but guesswork. One command resolves the
// whole batch: the per-component grep it replaces was run five times in a row in a
// recorded run, once per leased component.
test('one contract search resolves every leased component and the bases they extend', async () => {
  const entries = await catalog();
  const manifest = createComponentApiManifest(['EntityDetail', 'CommentsView'], entries);
  const searches = new Set(
    manifest.components.map(component => component.integration.contractSearch),
  );

  assert.equal(searches.size, 1, 'a second search per component is wasted context');
  assert.equal(manifest.contractSearch, [...searches][0]);
  assert.match(manifest.contractSearch, /EntityDetail\|CommentsView/u);
  // `interface CommentsViewProps extends BatchBContentProps` names its members
  // nowhere; a search that stops at the component directory answers nothing.
  assert.match(manifest.contractSearch, /ContentProps\|BaseProps/u);
  assert.doesNotMatch(manifest.contractSearch, /manus-business-components\/core\/EntityDetail/u);
});

test('no starter JSX renders a component other than its own', async () => {
  const wrong = (await catalog())
    .filter(entry => typeof entry.starterJsx === 'string' && entry.starterJsx.length > 0)
    .filter(entry => !entry.starterJsx.startsWith(`<${entry.name}`))
    .map(entry => `${entry.name}: ${entry.starterJsx.slice(0, 40)}`);

  assert.deepEqual(wrong, []);
});
