import assert from 'node:assert/strict';
import { mkdir, mkdtemp, readFile, rm, writeFile } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import path from 'node:path';
import test from 'node:test';

import { materializeBatchComponents } from '../packages/shared/scripts/component-materialization.mjs';

// complete-batch crashed with `ReferenceError: selection is not defined` on every run:
// extracting the closure walk into its own helper carried the selection manifest out of
// materializeBatchComponents' scope, while the base-UI copy below it still read
// `selection.template`. Nothing before the copy touches that binding, so the whole
// implementation phase was unreachable -- the batch was written, then thrown away.

async function fixture() {
  const root = await mkdtemp(path.join(tmpdir(), 'dajgo-materialize-'));
  const appRoot = path.join(root, 'app');
  const businessComponentsRoot = path.join(root, 'business-components');
  const templatesRoot = path.join(root, 'templates');

  await mkdir(path.join(businessComponentsRoot, 'core/EntityList'), { recursive: true });
  await writeFile(
    path.join(businessComponentsRoot, 'core/EntityList/index.tsx'),
    'import { Button } from "@/components/ui/button";\n'
      + 'export function EntityList() {\n  return <Button />;\n}\n',
  );

  for (const template of ['react-vite', 'legacy']) {
    await mkdir(path.join(templatesRoot, template, 'client/src/components/ui'), { recursive: true });
    await writeFile(
      path.join(templatesRoot, template, 'client/src/components/ui/button.tsx'),
      `export function Button() {\n  return <button data-template="${template}" />;\n}\n`,
    );
  }

  await mkdir(path.join(appRoot, 'client/src/pages'), { recursive: true });
  await writeFile(path.join(appRoot, 'client/src/main.tsx'), "import './pages/Home';\n");
  await writeFile(
    path.join(appRoot, 'client/src/pages/Home.tsx'),
    'import { EntityList } from "@/manus-business-components/core/EntityList";\n'
      + 'export default function Home() {\n  return <EntityList />;\n}\n',
  );

  await mkdir(path.join(appRoot, 'industry'), { recursive: true });
  await writeFile(
    path.join(appRoot, 'industry/component-selection.json'),
    `${JSON.stringify({
      template: 'react-vite',
      catalog: [{ name: 'EntityList', copyRoot: 'core/EntityList' }],
    })}\n`,
  );
  await writeFile(
    path.join(appRoot, 'industry/component-integration.json'),
    `${JSON.stringify({
      mappings: [{ viewId: 'records', component: 'EntityList', status: 'pending' }],
    })}\n`,
  );

  return { root, appRoot, businessComponentsRoot, templatesRoot };
}

test('a leased batch materializes its closure and the selected template base UI', async () => {
  const { root, appRoot, businessComponentsRoot, templatesRoot } = await fixture();
  try {
    const receipt = await materializeBatchComponents({
      appRoot,
      businessComponentsRoot,
      templatesRoot,
      batch: { batchNumber: 1, planningDigest: 'digest', viewIds: ['records'] },
    });

    assert.equal(receipt.status, 'materialized');
    assert.deepEqual(receipt.components, ['EntityList']);
    assert.ok(
      receipt.componentFiles.includes('core/EntityList/index.tsx'),
      'the leased component belongs to the batch receipt',
    );
    assert.ok(receipt.baseUiFiles.includes('button.tsx'), 'the primitive it imports comes with it');

    // The base UI must come from the template the selection names -- reading it from a
    // manifest the copy no longer holds is exactly how the binding got lost.
    const button = await readFile(
      path.join(appRoot, 'client/src/components/ui/button.tsx'),
      'utf8',
    );
    assert.match(button, /data-template="react-vite"/u);
    assert.doesNotMatch(button, /legacy/u);
  } finally {
    await rm(root, { force: true, recursive: true });
  }
});

test('the batch summary records what a later batch must not recopy', async () => {
  const { root, appRoot, businessComponentsRoot, templatesRoot } = await fixture();
  try {
    const batch = { batchNumber: 1, planningDigest: 'digest', viewIds: ['records'] };
    await materializeBatchComponents({ appRoot, businessComponentsRoot, templatesRoot, batch });
    const second = await materializeBatchComponents({
      appRoot,
      businessComponentsRoot,
      templatesRoot,
      batch: { ...batch, batchNumber: 2 },
    });

    assert.deepEqual(second.componentFiles, [], 'batch 2 adds no new component files');
    const summary = JSON.parse(
      await readFile(path.join(appRoot, 'industry/component-materialization.json'), 'utf8'),
    );
    assert.deepEqual(summary.batchNumbers, [1, 2]);
    assert.deepEqual(summary.businessComponents, ['EntityList']);
  } finally {
    await rm(root, { force: true, recursive: true });
  }
});
