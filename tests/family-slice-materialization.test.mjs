import assert from 'node:assert/strict';
import { mkdtemp, mkdir, readFile, writeFile } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import path from 'node:path';
import test from 'node:test';
import { materializeAuthoredFamilySlices } from '../packages/shared/scripts/manus-app-workflow.mjs';
import { APP_SHELL_PATH } from '../packages/shared/scripts/page-family-plan.mjs';

// The generated slice is a mount point, not a design: it carries the family marker
// and assigned View ids so complete-batch refuses the batch until real UI replaces
// it, and it decides nothing visual on the model's behalf.

const PLAN = {
  authoring: 'ai-authored',
  families: [
    {
      id: 'family-view-queue',
      renderKey: 'family:view-queue',
      implementationPath: 'client/src/pages/families/family-view-queue.tsx',
    },
    {
      id: 'family-view-detail',
      renderKey: 'family:view-detail',
      implementationPath: 'client/src/pages/families/family-view-detail.tsx',
    },
  ],
  assignments: [
    { viewId: 'view-queue', familyId: 'family-view-queue' },
    { viewId: 'view-detail', familyId: 'family-view-detail' },
  ],
};

async function appRootWithShell() {
  const root = await mkdtemp(path.join(tmpdir(), 'dajgo-slices-'));
  await mkdir(path.join(root, 'client/src/pages'), { recursive: true });
  await writeFile(
    path.join(root, APP_SHELL_PATH),
    'export default function Home() {\n  return <main>Example Page</main>;\n}\n',
  );
  return root;
}

test('each family gets a slice carrying its marker and assigned View ids', async () => {
  const root = await appRootWithShell();
  const created = await materializeAuthoredFamilySlices(root, PLAN);

  assert.equal(created.includes('client/src/pages/families/family-view-queue.tsx'), true);
  const slice = await readFile(
    path.join(root, 'client/src/pages/families/family-view-queue.tsx'),
    'utf8',
  );
  assert.match(slice, /family:view-queue/u);
  assert.match(slice, /view-queue/u);
  assert.match(slice, /export default function FamilyViewQueue\(\)/u);
});

test('the slice decides nothing visual: no classes, no copy, no layout', async () => {
  const root = await appRootWithShell();
  await materializeAuthoredFamilySlices(root, PLAN);
  const slice = await readFile(
    path.join(root, 'client/src/pages/families/family-view-detail.tsx'),
    'utf8',
  );
  const rendered = slice.slice(slice.indexOf('return'));

  assert.doesNotMatch(rendered, /className/u);
  assert.doesNotMatch(rendered, /tone|density|headerLayout/u);
  assert.doesNotMatch(rendered, /<(?:div|h[1-6]|p|span|Card)\b/u);
});

test('the shell mounts every slice and stays the model\'s to restructure', async () => {
  const root = await appRootWithShell();
  const created = await materializeAuthoredFamilySlices(root, PLAN);

  assert.equal(created.includes(APP_SHELL_PATH), true);
  const shell = await readFile(path.join(root, APP_SHELL_PATH), 'utf8');
  assert.match(shell, /import FamilyViewQueue from '@\/pages\/families\/family-view-queue';/u);
  assert.match(shell, /<FamilyViewQueue \/>/u);
  assert.match(shell, /<FamilyViewDetail \/>/u);
  assert.doesNotMatch(shell, /Example Page/u);
});

test('a compiled plan is left alone; the compiler owns its shell', async () => {
  const root = await appRootWithShell();
  const created = await materializeAuthoredFamilySlices(root, { ...PLAN, authoring: 'compiled' });

  assert.deepEqual(created, []);
  const shell = await readFile(path.join(root, APP_SHELL_PATH), 'utf8');
  assert.match(shell, /Example Page/u);
});

test('rerunning after implementation started overwrites nothing', async () => {
  const root = await appRootWithShell();
  await materializeAuthoredFamilySlices(root, PLAN);
  await writeFile(
    path.join(root, 'client/src/pages/families/family-view-queue.tsx'),
    '/* family:view-queue */ /* view-queue */ export default function FamilyViewQueue() { return <section>real</section>; }\n',
  );

  assert.deepEqual(await materializeAuthoredFamilySlices(root, PLAN), []);
  const slice = await readFile(
    path.join(root, 'client/src/pages/families/family-view-queue.tsx'),
    'utf8',
  );
  assert.match(slice, /real/u);
});
