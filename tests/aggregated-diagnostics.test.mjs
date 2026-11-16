import assert from 'node:assert/strict';
import { mkdtemp, mkdir, writeFile } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import path from 'node:path';
import test from 'node:test';
import { verifyComponentAdoption } from '../packages/shared/scripts/component-adoption.mjs';
import { missingVisualEvidence } from '../packages/shared/scripts/sync-visual-adoption.mjs';

// Throwing on the first bad item costs one finalize round per item: nine navigation
// anchors took nine runs, and a "pending" adoption took two more because the message
// never said what a finalized decision contains. A diagnostic that names one defect
// at a time is a diagnostic that hides the other four.

async function adoptionRoot(decisions) {
  const root = await mkdtemp(path.join(tmpdir(), 'dajgo-diag-'));
  await mkdir(path.join(root, 'industry'), { recursive: true });
  await writeFile(
    path.join(root, 'industry/component-selection.json'),
    JSON.stringify({ components: decisions.map(d => d.name) }),
  );
  return root;
}

test('every unfinished adoption decision is reported in one run', async () => {
  const decisions = [
    { name: 'EntityList', status: 'pending', rationale: '', evidence: [] },
    { name: 'EntityDetail', status: 'pending', rationale: '', evidence: [] },
    { name: 'GalleryView', status: 'reuse', rationale: 'too short', evidence: [] },
  ];
  const root = await adoptionRoot(decisions);

  await assert.rejects(
    () => verifyComponentAdoption(root, { schemaVersion: 1, decisions }),
    error => {
      assert.match(error.message, /one repair phase/u);
      // All three, not just the first.
      assert.match(error.message, /EntityList/u);
      assert.match(error.message, /EntityDetail/u);
      assert.match(error.message, /GalleryView/u);
      return true;
    },
  );
});

test('a pending decision states the full shape of both valid resolutions', async () => {
  const decisions = [{ name: 'EntityDetail', status: 'pending', rationale: '', evidence: [] }];
  const root = await adoptionRoot(decisions);

  await assert.rejects(
    () => verifyComponentAdoption(root, { schemaVersion: 1, decisions }),
    error => {
      // The second round previously failed on exactly these two fields.
      assert.match(error.message, /replacement/u);
      assert.match(error.message, /native-semantics/u);
      assert.match(error.message, /rationale/u);
      assert.match(error.message, /evidence/u);
      return true;
    },
  );
});

test('missing visual evidence names the token, region, and media role', () => {
  const manifest = {
    minimumContract: {
      colorTokens: [{ token: '--primary' }, { token: '--surface' }],
      typography: [{ role: 'display' }],
    },
    structureContract: {
      desktopRegions: [{ id: 'workbench' }],
      mobileRegions: [{ id: 'workbench' }],
      signature: { id: 'memorial-signature' },
      mediaRoles: [{ id: 'portrait', minimum: 2 }],
    },
  };
  const missing = missingVisualEvidence(manifest, [
    { kind: 'color', trait: '--primary' },
    { kind: 'media', trait: 'portrait' },
  ]);

  assert.deepEqual(missing, [
    'color:--surface',
    'typography:display',
    'layout:workbench',
    'responsive:workbench',
    'signature:memorial-signature',
    'media:portrait (have 1, need 2)',
  ]);
});
