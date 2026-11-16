import assert from 'node:assert/strict';
import { mkdtemp, mkdir, readFile, writeFile } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import path from 'node:path';
import test from 'node:test';
import {
  familyVisualContractTokens,
  materializeAuthoredFamilySlices,
} from '../packages/shared/scripts/manus-app-workflow.mjs';

const PLAN = {
  authoring: 'ai-authored',
  families: [
    {
      id: 'family-memorial',
      renderKey: 'family:memorial',
      implementationPath: 'client/src/pages/families/family-memorial.tsx',
    },
  ],
  assignments: [{ familyId: 'family-memorial', viewId: 'digital-memorial-portal-memorial' }],
};

async function scaffold({ signature = 'industry-signature' } = {}) {
  const root = await mkdtemp(path.join(tmpdir(), 'dajgo-visual-'));
  await mkdir(path.join(root, 'industry'), { recursive: true });
  await mkdir(path.join(root, 'client/src/pages'), { recursive: true });
  await writeFile(
    path.join(root, 'industry/final-app-definition.json'),
    JSON.stringify({ app: { name: 'Memorial', views: [], navigation: [], roles: [] } }),
  );
  if (signature) {
    await writeFile(
      path.join(root, 'industry/visual-adoption.json'),
      JSON.stringify({ structureContract: { signature: { id: signature } } }),
    );
  }
  await materializeAuthoredFamilySlices(root, PLAN);
  return root;
}

test('each View owes a layout and a responsive token', () => {
  assert.deepEqual(familyVisualContractTokens(['a', 'b']), [
    'layout:a',
    'responsive:a',
    'layout:b',
    'responsive:b',
  ]);
  assert.deepEqual(familyVisualContractTokens([]), []);
});

// Visual adoption evidence is discovered only from data-visual-contract tokens, so an
// authored app that never stamps them reports every region as missing evidence with
// nothing in the brief naming the marker.
test('the scaffolded slice stamps its own region tokens', async () => {
  const root = await scaffold();
  const slice = await readFile(
    path.join(root, 'client/src/pages/families/family-memorial.tsx'),
    'utf8',
  );

  assert.match(slice, /data-visual-contract="layout:digital-memorial-portal-memorial responsive:digital-memorial-portal-memorial"/u);
  assert.match(slice, /data-page-family="family-memorial"/u);
});

test('the shell carries the app-wide signature token', async () => {
  const root = await scaffold();
  const shell = await readFile(path.join(root, 'client/src/pages/Home.tsx'), 'utf8');

  assert.match(shell, /data-visual-contract="signature:industry-signature"/u);
});

test('an app with no declared signature gets no invented one', async () => {
  const root = await scaffold({ signature: '' });
  const shell = await readFile(path.join(root, 'client/src/pages/Home.tsx'), 'utf8');

  assert.doesNotMatch(shell, /data-visual-contract/u);
});
