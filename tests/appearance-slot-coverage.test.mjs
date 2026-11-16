import assert from 'node:assert/strict';
import { readFile } from 'node:fs/promises';
import test from 'node:test';

// The recipe now reaches every component, which only matters if the component reads
// what the recipe sends. Three of them advertised slots in their type and applied a
// hardcoded recipe instead: EntityForm dropped the caller's fields/label/input/actions,
// EntityList dropped toolbar. A slot in the union that nothing renders is a knob the
// model can turn with no effect — the same defect as an unmounted chrome, in miniature.

const COMPONENTS = new URL('../packages/shared/BusinessComponents/', import.meta.url);

const slotsOf = source => {
  const union = /Slot\s*=\s*([^;]+);/u.exec(source)?.[1] ?? '';
  return [...union.matchAll(/["']([a-z-]+)["']/giu)].map(match => match[1]);
};

const applied = source => new Set([...source.matchAll(/classNames\??\.([a-zA-Z]+)/gu)].map(match => match[1]));

test('EntityList renders every slot it declares', async () => {
  const source = await readFile(new URL('core/EntityList/index.tsx', COMPONENTS), 'utf8');
  const reached = applied(source);

  for (const slot of slotsOf(source)) {
    // root is applied through resolveCoreAppearanceClassName, not by name.
    if (slot === 'root') continue;
    assert.ok(reached.has(slot), `EntityList declares "${slot}" and never applies it`);
  }
});

test('EntityForm renders every slot it declares', async () => {
  const source = await readFile(new URL('core/EntityForm/index.tsx', COMPONENTS), 'utf8');
  const reached = applied(source);

  for (const slot of slotsOf(source)) {
    if (slot === 'root') continue;
    assert.ok(reached.has(slot), `EntityForm declares "${slot}" and never applies it`);
  }
});

// The component's own recipe stays the default; the caller's class is added, not
// replaced, so a family that sets nothing still gets the layout it had.
test('a component recipe defaults rather than overrides', async () => {
  const list = await readFile(new URL('core/EntityList/index.tsx', COMPONENTS), 'utf8');
  const form = await readFile(new URL('core/EntityForm/index.tsx', COMPONENTS), 'utf8');

  assert.match(list, /\[coreRecipes\.toolbar, appearance\?\.classNames\?\.toolbar\]\.filter\(Boolean\)/u);
  assert.match(form, /\[variantClassName, props\.appearance\?\.classNames\?\.fields\]\.filter\(Boolean\)/u);
});

// CatalogView and PageSection delegate to the shared batchB surface, which already
// applies every slot in its union; this pins that it keeps doing so.
test('the shared catalog surface applies its slots', async () => {
  const source = await readFile(new URL('core/shared/batchB.tsx', COMPONENTS), 'utf8');
  const reached = applied(source);

  for (const slot of ['summary', 'collection', 'item', 'actions']) {
    assert.ok(reached.has(slot), `batchB declares "${slot}" and never applies it`);
  }
});
