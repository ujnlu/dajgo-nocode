import assert from 'node:assert/strict';
import { mkdtemp, mkdir, rm, writeFile } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import path from 'node:path';
import test from 'node:test';
import { computeDependencyDigest } from '../packages/shared/scripts/stage-receipts.mjs';
import { computeAppBuildDigest } from '../packages/shared/scripts/browser-qa-evidence.mjs';

// Every finalize stage shared one digest over all product source. A repair edits
// product source by definition, so the key changed on every retry and `pnpm install`
// reinstalled dependencies that had not moved since the scaffold — a full reinstall
// per repair round, for nothing.

async function app() {
  const root = await mkdtemp(path.join(tmpdir(), 'dajgo-digest-'));
  await mkdir(path.join(root, 'client/src/pages'), { recursive: true });
  await mkdir(path.join(root, 'patches'), { recursive: true });
  await writeFile(path.join(root, 'package.json'), '{"name":"generated"}');
  await writeFile(path.join(root, 'pnpm-lock.yaml'), 'lockfileVersion: 9');
  await writeFile(path.join(root, 'patches/wouter.patch'), 'diff --git a b');
  await writeFile(path.join(root, 'client/src/pages/Home.tsx'), 'export default () => <main />;');
  return root;
}

test('a product-source repair leaves the dependency digest untouched', async () => {
  const root = await app();
  const before = await computeDependencyDigest(root);
  const sourceBefore = await computeAppBuildDigest(root);

  await writeFile(
    path.join(root, 'client/src/pages/Home.tsx'),
    'export default () => <main className="bg-card" />;',
  );

  assert.equal(await computeDependencyDigest(root), before, 'install must stay reusable');
  assert.notEqual(await computeAppBuildDigest(root), sourceBefore, 'source stages must rerun');
  await rm(root, { recursive: true });
});

test('a lockfile or manifest change does invalidate install', async () => {
  const root = await app();
  const before = await computeDependencyDigest(root);

  await writeFile(path.join(root, 'pnpm-lock.yaml'), 'lockfileVersion: 9\n  added');
  assert.notEqual(await computeDependencyDigest(root), before);
  await rm(root, { recursive: true });
});

test('a changed patch invalidates install, since patches apply during it', async () => {
  const root = await app();
  const before = await computeDependencyDigest(root);

  await writeFile(path.join(root, 'patches/wouter.patch'), 'diff --git a b\n+changed');
  assert.notEqual(await computeDependencyDigest(root), before);
  await rm(root, { recursive: true });
});

test('a missing manifest is stable rather than throwing', async () => {
  const root = await mkdtemp(path.join(tmpdir(), 'dajgo-digest-'));

  const digest = await computeDependencyDigest(root);
  assert.equal(typeof digest, 'string');
  assert.equal(await computeDependencyDigest(root), digest);
  await rm(root, { recursive: true });
});
