import assert from 'node:assert/strict';
import { mkdtemp, mkdir, readFile, writeFile } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import path from 'node:path';
import test from 'node:test';
import {
  pageFamiliesForPath,
  restorePageFamilyMarkers,
  protectedContractPathsForBatch,
} from '../packages/shared/scripts/manus-app-workflow.mjs';

const SHELL = 'client/src/pages/Home.tsx';

function familyPlan() {
  return {
    families: [
      {
        id: 'family-digital-memorial-portal-photos',
        renderKey: 'family:digital-memorial-portal-photos',
        implementationPath: SHELL,
      },
      {
        id: 'family-digital-memorial-portal-submit-photo',
        renderKey: 'family:digital-memorial-portal-submit-photo',
        implementationPath: SHELL,
      },
      {
        id: 'family-digital-memorial-portal-tributes',
        renderKey: 'family:digital-memorial-portal-tributes',
        implementationPath: 'client/src/pages/families/Tributes.tsx',
      },
    ],
  };
}

async function appRootWith(shellSource) {
  const root = await mkdtemp(path.join(tmpdir(), 'page-family-markers-'));
  await mkdir(path.join(root, 'client/src/pages'), { recursive: true });
  await writeFile(path.join(root, SHELL), shellSource);
  return root;
}

test('a batch rewrite that dropped a later family marker is reseeded, not repaired by hand', async () => {
  const root = await appRootWith(
    '/* page-family-render-keys: family:digital-memorial-portal-photos */\nexport default function Home() { return null; }\n',
  );

  const restored = await restorePageFamilyMarkers(root, familyPlan(), [SHELL]);

  assert.deepEqual(restored, [SHELL]);
  const source = await readFile(path.join(root, SHELL), 'utf8');
  assert.match(source, /family:digital-memorial-portal-submit-photo/u);
  assert.match(source, /family:digital-memorial-portal-photos/u);
  assert.equal(source.match(/page-family-render-keys/gu).length, 1);
  assert.match(source, /export default function Home\(\)/u);
});

test('reseeding never claims a family that lives in another file', async () => {
  const root = await appRootWith('export default function Home() { return null; }\n');

  await restorePageFamilyMarkers(root, familyPlan(), [SHELL]);

  const source = await readFile(path.join(root, SHELL), 'utf8');
  assert.doesNotMatch(source, /family:digital-memorial-portal-tributes/u);
});

test('a file whose families are all marked is left byte-identical', async () => {
  const authored = [
    '/* family:digital-memorial-portal-photos */',
    '// family-digital-memorial-portal-submit-photo',
    'export default function Home() { return null; }',
    '',
  ].join('\n');
  const root = await appRootWith(authored);

  const restored = await restorePageFamilyMarkers(root, familyPlan(), [SHELL]);

  assert.deepEqual(restored, []);
  assert.equal(await readFile(path.join(root, SHELL), 'utf8'), authored);
});

test('a missing implementation file is left for the View gate to report', async () => {
  const root = await mkdtemp(path.join(tmpdir(), 'page-family-markers-'));

  assert.deepEqual(await restorePageFamilyMarkers(root, familyPlan(), [SHELL]), []);
});

test('the shared shell is not hash-protected while the batch leases it', () => {
  assert.equal(protectedContractPathsForBatch([SHELL]).includes(SHELL), false);
  assert.ok(protectedContractPathsForBatch([SHELL]).includes('client/src/runtime/app-contract.ts'));
  assert.ok(protectedContractPathsForBatch([]).includes(SHELL));
});

test('families are grouped by the file they are planned into', () => {
  assert.deepEqual(
    pageFamiliesForPath(familyPlan(), SHELL).map(family => family.id),
    ['family-digital-memorial-portal-photos', 'family-digital-memorial-portal-submit-photo'],
  );
  assert.deepEqual(pageFamiliesForPath(familyPlan(), 'client/src/pages/Nope.tsx'), []);
});
