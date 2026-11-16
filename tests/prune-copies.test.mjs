import assert from 'node:assert/strict';
import { access, mkdir, mkdtemp, rm, writeFile } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import path from 'node:path';
import test from 'node:test';
import {
  copiedAssetReachabilityProblems,
  pruneUnreachableCopies,
} from '../packages/shared/scripts/component-materialization.mjs';

async function makeApp() {
  const appRoot = await mkdtemp(path.join(tmpdir(), 'dajgo-prune-'));
  const src = path.join(appRoot, 'client/src');
  await mkdir(path.join(src, 'pages'), { recursive: true });
  await mkdir(path.join(src, 'manus-business-components/core/EntityList'), { recursive: true });
  await mkdir(path.join(src, 'manus-business-components/shared'), { recursive: true });
  await writeFile(path.join(src, 'main.tsx'), "import Home from './pages/Home';\nexport default Home;\n");
  await writeFile(
    path.join(src, 'pages/Home.tsx'),
    "import { EntityList } from '@/manus-business-components/core/EntityList';\nexport default function Home() { return <EntityList />; }\n",
  );
  await writeFile(
    path.join(src, 'manus-business-components/core/EntityList/index.tsx'),
    'export function EntityList() { return null; }\n',
  );
  // Orphans: copied by an earlier batch closure, referenced by nothing.
  await writeFile(
    path.join(src, 'manus-business-components/shared/BusinessField.tsx'),
    'export function BusinessField() { return null; }\n',
  );
  await writeFile(
    path.join(src, 'manus-business-components/shared/BusinessToolbar.tsx'),
    'export function BusinessToolbar() { return null; }\n',
  );
  return { appRoot, src };
}

test('pruning runs to a fixed point: base-ui copies orphaned by the sweep go in the same call', async () => {
  const { appRoot, src } = await makeApp();
  try {
    await mkdir(path.join(src, 'components/ui'), { recursive: true });
    // Orphaned business copy is badge.tsx's only importer; button.tsx stays adopted.
    await writeFile(
      path.join(src, 'manus-business-components/shared/LegacyPanel.tsx'),
      "import { Badge } from '@/components/ui/badge';\nexport function LegacyPanel() { return <Badge />; }\n",
    );
    await writeFile(path.join(src, 'components/ui/badge.tsx'), 'export function Badge() { return null; }\n');
    await writeFile(path.join(src, 'components/ui/button.tsx'), 'export function Button() { return null; }\n');
    await writeFile(
      path.join(src, 'manus-business-components/core/EntityList/index.tsx'),
      "import { Button } from '@/components/ui/button';\nexport function EntityList() { return <Button />; }\n",
    );
    const { pruned } = await pruneUnreachableCopies(appRoot);
    assert.ok(
      pruned.includes('client/src/components/ui/badge.tsx'),
      'badge orphaned by the business prune must be pruned in the same call',
    );
    await access(path.join(src, 'components/ui/button.tsx'));
    assert.deepEqual(await copiedAssetReachabilityProblems(appRoot), [], 'assert must pass right after pruning');
  } finally {
    await rm(appRoot, { force: true, recursive: true });
  }
});

test('every missing materialized import is reported in one pass instead of one per run', async () => {
  const { appRoot, src } = await makeApp();
  try {
    await writeFile(
      path.join(src, 'pages/Home.tsx'),
      [
        "import { EntityList } from '@/manus-business-components/core/EntityList';",
        "import { CommentsView } from '@/manus-business-components/core/CommentsView';",
        "import { Badge } from '@/components/ui/badge';",
        "import { Item } from '@/components/ui/item';",
        'export default function Home() { return <EntityList />; }',
        '',
      ].join('\n'),
    );
    const problems = await copiedAssetReachabilityProblems(appRoot);
    const missing = problems.filter(line => line.startsWith('COMPONENT_MATERIALIZATION_MISSING:'));
    assert.equal(missing.length, 3, `all missing imports surface together, got: ${problems.join(' | ')}`);
    assert.ok(missing.some(line => line.includes('manus-business-components/core/CommentsView')));
    assert.ok(missing.some(line => line.includes('components/ui/badge')));
    assert.ok(missing.some(line => line.includes('components/ui/item')));
    const { pruned } = await pruneUnreachableCopies(appRoot);
    assert.ok(Array.isArray(pruned), 'pruning must not throw on missing imports');
  } finally {
    await rm(appRoot, { force: true, recursive: true });
  }
});

test('finalize prunes orphaned copied components and keeps adopted ones', async () => {
  const { appRoot, src } = await makeApp();
  try {
    const before = await copiedAssetReachabilityProblems(appRoot);
    assert.equal(before.length, 2, 'both orphans must be detected first');
    const { pruned } = await pruneUnreachableCopies(appRoot);
    assert.deepEqual(pruned.sort(), [
      'client/src/manus-business-components/shared/BusinessField.tsx',
      'client/src/manus-business-components/shared/BusinessToolbar.tsx',
    ]);
    await assert.rejects(
      access(path.join(src, 'manus-business-components/shared/BusinessField.tsx')),
      'orphan must be deleted',
    );
    await access(path.join(src, 'manus-business-components/core/EntityList/index.tsx'));
    assert.deepEqual(await copiedAssetReachabilityProblems(appRoot), [], 'reachability must pass after pruning');
    const again = await pruneUnreachableCopies(appRoot);
    assert.deepEqual(again.pruned, [], 'pruning is idempotent');
  } finally {
    await rm(appRoot, { force: true, recursive: true });
  }
});
