import assert from 'node:assert/strict';
import { mkdtemp, mkdir, readFile, rm, writeFile } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import path from 'node:path';
import test from 'node:test';

import {
  COMPONENT_CLOSURE_LEDGER,
  materializeImportClosure,
} from '../packages/shared/scripts/copy-component-closure.mjs';

// SKILL.md has always told the batch that a partial component match is handled by
// modifying the copied BusinessComponent inside the generated app. The copier
// overwrote its target unconditionally, so the next complete-batch whose closure
// included that file reverted the adaptation without saying so -- the instruction was
// not merely unsanctioned by any lease, it was undone by the pipeline.

async function library() {
  const sourceRoot = await mkdtemp(path.join(tmpdir(), 'closure-src-'));
  await mkdir(path.join(sourceRoot, 'core/GalleryView'), { recursive: true });
  await writeFile(
    path.join(sourceRoot, 'core/GalleryView/index.tsx'),
    'export function GalleryView() {\n  return <figure />;\n}\n',
  );
  return sourceRoot;
}

async function materialize(sourceRoot, appRoot) {
  return materializeImportClosure({
    sourceRoot,
    outputRoot: path.join(appRoot, 'client/src/manus-business-components'),
    entries: ['core/GalleryView/index.tsx'],
    appRoot,
  });
}

test('an adapted component copy survives the next materialization', async () => {
  const sourceRoot = await library();
  const appRoot = await mkdtemp(path.join(tmpdir(), 'closure-app-'));
  const copy = path.join(appRoot, 'client/src/manus-business-components/core/GalleryView/index.tsx');
  try {
    await materialize(sourceRoot, appRoot);
    const adapted = 'export function GalleryView() {\n  return <figure data-adapted="true" />;\n}\n';
    await writeFile(copy, adapted);

    const second = await materialize(sourceRoot, appRoot);

    assert.equal(await readFile(copy, 'utf8'), adapted, 'the adaptation must not be reverted');
    assert.deepEqual(second.adapted, ['client/src/manus-business-components/core/GalleryView/index.tsx']);
    assert.deepEqual(second.written, [], 'nothing was rewritten this round');
    // The closure is still the whole surface; callers use it as the file list.
    assert.deepEqual(second.copied, ['core/GalleryView/index.tsx']);
  } finally {
    await rm(sourceRoot, { force: true, recursive: true });
    await rm(appRoot, { force: true, recursive: true });
  }
});

// A file the model never touched still has to track the library, or a barrel that
// legitimately changes as the closure grows would freeze at its first version.
test('an untouched copy still refreshes', async () => {
  const sourceRoot = await library();
  const appRoot = await mkdtemp(path.join(tmpdir(), 'closure-app-'));
  const copy = path.join(appRoot, 'client/src/manus-business-components/core/GalleryView/index.tsx');
  try {
    await materialize(sourceRoot, appRoot);
    const updated = 'export function GalleryView() {\n  return <figure data-v2="true" />;\n}\n';
    await writeFile(path.join(sourceRoot, 'core/GalleryView/index.tsx'), updated);

    const second = await materialize(sourceRoot, appRoot);

    assert.equal(await readFile(copy, 'utf8'), updated);
    assert.deepEqual(second.adapted, []);
  } finally {
    await rm(sourceRoot, { force: true, recursive: true });
    await rm(appRoot, { force: true, recursive: true });
  }
});

test('the ledger records what materialization wrote, not what is on disk', async () => {
  const sourceRoot = await library();
  const appRoot = await mkdtemp(path.join(tmpdir(), 'closure-app-'));
  try {
    await materialize(sourceRoot, appRoot);
    const ledger = JSON.parse(await readFile(path.join(appRoot, COMPONENT_CLOSURE_LEDGER), 'utf8'));

    assert.equal(ledger.schemaVersion, 1);
    assert.match(
      ledger.files['client/src/manus-business-components/core/GalleryView/index.tsx'],
      /^[0-9a-f]{64}$/u,
    );
  } finally {
    await rm(sourceRoot, { force: true, recursive: true });
    await rm(appRoot, { force: true, recursive: true });
  }
});

// Without an appRoot there is no ledger to consult, and the old unconditional copy is
// the only safe behaviour.
test('a call with no appRoot keeps copying unconditionally', async () => {
  const sourceRoot = await library();
  const outputRoot = await mkdtemp(path.join(tmpdir(), 'closure-out-'));
  const copy = path.join(outputRoot, 'core/GalleryView/index.tsx');
  try {
    await materializeImportClosure({ sourceRoot, outputRoot, entries: ['core/GalleryView/index.tsx'] });
    await writeFile(copy, 'edited\n');
    const second = await materializeImportClosure({
      sourceRoot,
      outputRoot,
      entries: ['core/GalleryView/index.tsx'],
    });

    assert.notEqual(await readFile(copy, 'utf8'), 'edited\n');
    assert.deepEqual(second.adapted, []);
  } finally {
    await rm(sourceRoot, { force: true, recursive: true });
    await rm(outputRoot, { force: true, recursive: true });
  }
});

// The first attempt to grant the write filtered on `status === 'adapt'`. A mapping is
// created `pending` and only promoted from evidence found in product sources, so at
// the lease that needs the write this batch's own Views are always still pending --
// the grant never applied to a single component.
test('a mapped component is adaptable whatever its integration status says', async () => {
  const { adaptableComponentCandidates } = await import(
    '../packages/shared/scripts/manus-app-workflow.mjs'
  );
  const mappings = [
    { viewId: 'portal-photos', component: 'GalleryView', status: 'pending' },
    { viewId: 'portal-home', component: 'EntityList', status: 'reuse' },
    { viewId: 'portal-elsewhere', component: 'KanbanBoard', status: 'adapt' },
  ];

  const granted = adaptableComponentCandidates(mappings, ['portal-photos', 'portal-home']);

  assert.deepEqual(
    granted.map(entry => entry.component).sort(),
    ['EntityList', 'GalleryView'],
    'pending is the only status a fresh View ever has, so it cannot be the gate',
  );
  assert.ok(
    !granted.some(entry => entry.component === 'KanbanBoard'),
    'a View this batch does not hold stays closed',
  );
  assert.deepEqual(granted.find(entry => entry.component === 'GalleryView').candidates, [
    'client/src/manus-business-components/core/GalleryView/index.tsx',
    'client/src/manus-business-components/enterprise/GalleryView/index.tsx',
    'client/src/manus-business-components/presentation/GalleryView/index.tsx',
  ]);
});

test('no mappings and no views grant nothing', async () => {
  const { adaptableComponentCandidates } = await import(
    '../packages/shared/scripts/manus-app-workflow.mjs'
  );

  assert.deepEqual(adaptableComponentCandidates(), []);
  assert.deepEqual(adaptableComponentCandidates([{ viewId: 'a', component: 'X' }], []), []);
});

// An adapted copy was recorded as `reuse`: the status only moved to `adapt` when the
// mapping already said so, and nothing sets that before the slice is written.
test('an adapted copy is reported as adapt, not reuse', async () => {
  const { adaptedComponentNames } = await import(
    '../packages/shared/scripts/component-integration.mjs'
  );
  const sourceRoot = await library();
  const appRoot = await mkdtemp(path.join(tmpdir(), 'closure-app-'));
  const copy = path.join(appRoot, 'client/src/manus-business-components/core/GalleryView/index.tsx');
  try {
    await materialize(sourceRoot, appRoot);
    assert.deepEqual([...(await adaptedComponentNames(appRoot))], [], 'a pristine copy is not adapted');

    await writeFile(copy, 'export function GalleryView() {\n  return <figure data-adapted />;\n}\n');
    assert.deepEqual([...(await adaptedComponentNames(appRoot))], ['GalleryView']);
  } finally {
    await rm(sourceRoot, { force: true, recursive: true });
    await rm(appRoot, { force: true, recursive: true });
  }
});

test('an app with no ledger reports nothing adapted', async () => {
  const { adaptedComponentNames } = await import(
    '../packages/shared/scripts/component-integration.mjs'
  );
  const appRoot = await mkdtemp(path.join(tmpdir(), 'closure-empty-'));
  try {
    assert.deepEqual([...(await adaptedComponentNames(appRoot))], []);
  } finally {
    await rm(appRoot, { force: true, recursive: true });
  }
});

test('the integration status is derived from the ledger, not from the previous status', async () => {
  const integration = await readFile(
    new URL('../packages/shared/scripts/component-integration.mjs', import.meta.url),
    'utf8',
  );

  assert.match(integration, /const adapted = await adaptedComponentNames\(root\);/u);
  assert.match(
    integration,
    /adapted\.has\(mapping\.component\) \|\| mapping\.status === 'adapt'/u,
    'the ledger has to be able to promote a mapping that never said adapt',
  );
});

// The closure used to land only at complete-batch, so the component a batch was told
// to use did not exist while it wrote against it.
test('the batch closure is copied when the batch is leased', async () => {
  const workflow = await readFile(
    new URL('../packages/shared/scripts/manus-app-workflow.mjs', import.meta.url),
    'utf8',
  );
  const lease = workflow.indexOf('await prematerializeBatchComponents(');
  const grant = workflow.indexOf('const adaptableComponentFiles = []');

  assert.ok(lease > 0, 'the lease must copy the closure');
  assert.ok(lease < grant, 'it has to happen before the lease decides what is adaptable');
  assert.match(workflow, /\(await modulePathExists\(resolvedRoot, entry\.importPath\)\)\s*\?\s*\{ \.\.\.entry, exists: true \}/u);
});
