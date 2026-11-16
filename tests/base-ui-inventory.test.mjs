import assert from 'node:assert/strict';
import path from 'node:path';
import test from 'node:test';
import { scanBaseUiInventory } from '../packages/shared/scripts/manus-app-workflow.mjs';

// The scaffold installs 53 primitives; the brief used to name two while calling
// itself a complete contract and forbidding discovery. A model told that only
// Button and Card exist renders a status count as text and a region as a hairline
// box — which is exactly what shipped.
const TEMPLATE = 'packages/shared/templates/web-db-user';

test('the inventory is read from disk, not maintained by hand', async () => {
  const modules = await scanBaseUiInventory(TEMPLATE);

  assert.ok(modules.length > 40, `expected the installed library, got ${modules.length}`);
  const byName = new Map(modules.map(entry => [entry.module, entry]));
  // The primitives whose absence flattened the pages.
  for (const name of ['badge', 'table', 'tabs', 'avatar', 'progress', 'separator', 'chart']) {
    assert.ok(byName.has(name), `${name} must reach the model`);
  }
});

test('multi-export modules carry every export the JSX needs', async () => {
  const modules = await scanBaseUiInventory(TEMPLATE);
  const table = modules.find(entry => entry.module === 'table');

  assert.equal(table.importPath, '@/components/ui/table');
  for (const name of ['Table', 'TableHeader', 'TableBody', 'TableRow', 'TableCell']) {
    assert.ok(table.exports.includes(name), `${name} missing from the table contract`);
  }
});

test('the inventory stays well inside the brief budget', async () => {
  const modules = await scanBaseUiInventory(TEMPLATE);

  assert.ok(Buffer.byteLength(JSON.stringify(modules)) < 12_000);
});

test('a missing ui directory yields an empty inventory, not a crash', async () => {
  assert.deepEqual(await scanBaseUiInventory(path.join(TEMPLATE, 'does-not-exist')), []);
});
