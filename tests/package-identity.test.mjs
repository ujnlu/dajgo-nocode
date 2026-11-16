import assert from 'node:assert/strict';
import { execFileSync } from 'node:child_process';
import { mkdir, mkdtemp, rm, writeFile } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import test from 'node:test';
import { computePackageIdentity } from '../scripts/package-identity.mjs';
import { installedSkillIdentity } from '../packages/shared/scripts/skill-identity.mjs';

const repoRoot = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..');

async function makePackage() {
  const root = await mkdtemp(path.join(tmpdir(), 'dajgo-identity-'));
  await writeFile(path.join(root, 'SKILL.md'), '# skill\n');
  await mkdir(path.join(root, 'assets'), { recursive: true });
  await writeFile(path.join(root, 'assets/a.mjs'), 'export const a = 1;\n');
  await mkdir(path.join(root, 'node_modules/dep'), { recursive: true });
  await writeFile(path.join(root, 'node_modules/dep/index.js'), 'junk\n');
  return root;
}

test('tree hash changes with content, ignores excluded paths and itself', async () => {
  const root = await makePackage();
  try {
    const options = {
      skill: { name: 'x', version: '1.0.0' },
      exclude: ['node_modules'],
      entrypoints: ['SKILL.md'],
    };
    const first = computePackageIdentity(root, options);
    assert.equal(first.content.fileCount, 2);
    assert.equal(first.content.algorithm, 'sha256-file-list-v1');
    assert.match(first.entrypoints['SKILL.md'], /^[0-9a-f]{64}$/u);

    // Excluded churn and the identity file itself do not move the hash.
    await writeFile(path.join(root, 'node_modules/dep/index.js'), 'different junk\n');
    await writeFile(path.join(root, 'package-identity.json'), '{}\n');
    assert.equal(computePackageIdentity(root, options).content.treeSha256, first.content.treeSha256);

    // Shipped content does.
    await writeFile(path.join(root, 'assets/a.mjs'), 'export const a = 2;\n');
    assert.notEqual(computePackageIdentity(root, options).content.treeSha256, first.content.treeSha256);
  } finally {
    await rm(root, { force: true, recursive: true });
  }
});

test('installed identity prefers package-identity.json over package.json', async () => {
  const root = await makePackage();
  try {
    await writeFile(
      path.join(root, 'package-identity.json'),
      JSON.stringify({ schemaVersion: 1, skill: { name: 'installed-skill', version: '9.9.9' } }),
    );
    const nested = path.join(root, 'assets');
    const identity = installedSkillIdentity(nested);
    assert.equal(identity.name, 'installed-skill');
    assert.equal(identity.version, '9.9.9');
    assert.equal(identity.source, 'installed-package');
  } finally {
    await rm(root, { force: true, recursive: true });
  }
});

test('source checkout resolves the repo package.json version', () => {
  const identity = installedSkillIdentity(
    path.join(repoRoot, 'packages/shared/scripts'),
  );
  assert.equal(identity.name, 'dajago-app-template');
  assert.equal(identity.source, 'source-checkout');
  assert.match(identity.version, /^\d+\.\d+\.\d+$/u);
});

test('bootstrap-selection --version prints the installed identity and exits zero', () => {
  const stdout = execFileSync(
    process.execPath,
    [path.join(repoRoot, 'packages/shared/scripts/bootstrap-selection.mjs'), '--version'],
    { encoding: 'utf8' },
  );
  const identity = JSON.parse(stdout);
  assert.equal(identity.name, 'dajago-app-template');
  assert.ok(['source-checkout', 'installed-package'].includes(identity.source));
});
