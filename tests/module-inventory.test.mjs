import assert from 'node:assert/strict';
import { mkdtemp, mkdir, writeFile } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import path from 'node:path';
import test from 'node:test';
import { moduleInventoryProblems } from '../packages/shared/scripts/manus-app-workflow.mjs';

// A leased batch sees the template and base UI on disk and nothing else:
// client/src/manus-business-components/ is created by complete-batch, after this
// batch is written. Checking it at lease time blocked the very first batch of every
// app. `exists` may only describe what the scaffold already placed.

async function scaffoldRoot() {
  const root = await mkdtemp(path.join(tmpdir(), 'dajgo-inventory-'));
  await mkdir(path.join(root, 'client/src/components/ui'), { recursive: true });
  await mkdir(path.join(root, 'client/src/lib'), { recursive: true });
  await writeFile(path.join(root, 'client/src/components/ui/button.tsx'), 'export const Button = 1;');
  await writeFile(path.join(root, 'client/src/components/ui/card.tsx'), 'export const Card = 1;');
  await writeFile(path.join(root, 'client/src/lib/trpc.ts'), 'export const trpc = 1;');
  return root;
}

test('a freshly scaffolded app leases its first batch without a module error', async () => {
  const root = await scaffoldRoot();
  const inventory = {
    modules: [
      { importPath: '@/lib/trpc', exists: true },
      { importPath: '@/components/ui/button', exists: true },
      // Not on disk yet, and correctly stated as a promise rather than a fact.
      { importPath: '@/manus-business-components/contracts', existsAfterCompleteBatch: true },
      { importPath: '@/manus-business-components/core/EntityList', existsAfterCompleteBatch: true },
    ],
  };

  assert.deepEqual(moduleInventoryProblems(inventory), []);
});

test('a module the scaffold really failed to place is still reported', async () => {
  const inventory = { modules: [{ importPath: '@/lib/trpc', exists: false }] };

  assert.deepEqual(moduleInventoryProblems(inventory), ['@/lib/trpc']);
});

test('business component paths are never checked for scaffold-time existence', () => {
  const inventory = {
    modules: [
      { importPath: '@/manus-business-components/contracts', existsAfterCompleteBatch: true },
      { importPath: '@/manus-business-components/core/GalleryView', existsAfterCompleteBatch: true },
    ],
  };

  assert.deepEqual(moduleInventoryProblems(inventory), []);
  assert.equal(
    inventory.modules.every(entry => entry.exists === undefined),
    true,
    'a deferred module must not carry an exists claim at all',
  );
});
