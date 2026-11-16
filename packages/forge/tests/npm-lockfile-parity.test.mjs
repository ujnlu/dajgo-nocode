import test from 'node:test';
import assert from 'node:assert/strict';
import { readFile } from 'node:fs/promises';
import path from 'node:path';
import { pnpmDirectVersions, TEMPLATE_ROOT } from '../scripts/npm-lockfile.mjs';

// The reviewer's first command.
//
// The template installs with pnpm and every gate in this repo runs against the tree
// `pnpm-lock.yaml` resolved. A reviewer does not run `pnpm install`; an acceptance review
// of a delivered console opened its engineering findings with 「先修正依赖锁定使标准
// npm ci 可用」, and what it had hit was two separate things: no `package-lock.json`
// existed at all, and `npm install` refused the tree anyway (`@builder.io/vite-plugin-jsx-loc`
// declares `peer vite@^4 || ^5` against vite 7, which pnpm tolerates and npm does not).
//
// Both halves are fixed in files that a dependency bump silently invalidates, which is what
// this test is for. It is offline: it compares three files on disk and installs nothing.
const read = async name => JSON.parse(await readFile(path.join(TEMPLATE_ROOT, name), 'utf8'));

test('npm lockfile pins the direct dependencies pnpm resolved', async () => {
  const manifest = await read('package.json');
  const lockfile = await read('package-lock.json');
  const pnpmVersions = pnpmDirectVersions(
    await readFile(path.join(TEMPLATE_ROOT, 'pnpm-lock.yaml'), 'utf8'),
  );
  assert.ok(Object.keys(pnpmVersions).length > 50, 'pnpm-lock.yaml parsed to nothing');

  const declared = { ...manifest.dependencies, ...manifest.devDependencies };
  const drifted = [];
  for (const name of Object.keys(declared)) {
    const entry = lockfile.packages[`node_modules/${name}`];
    if (!entry) {
      drifted.push(`${name}: no entry in package-lock.json`);
      continue;
    }
    // Parity with pnpm, not merely "some version in the range". A fresh
    // `npm install --package-lock-only` moved 70 of these 88 to newer versions inside the
    // same `^` ranges -- a lockfile that installs an application nobody has run.
    if (pnpmVersions[name] && entry.version !== pnpmVersions[name]) {
      drifted.push(`${name}: pnpm ${pnpmVersions[name]} vs npm ${entry.version}`);
    }
  }
  assert.deepEqual(drifted, [], 'regenerate with `node packages/forge/scripts/npm-lockfile.mjs`');
});

test('npm lockfile records the manifest npm ci checks it against', async () => {
  const manifest = await read('package.json');
  const lockfile = await read('package-lock.json');
  const root = lockfile.packages[''];
  // `npm ci` refuses outright when these disagree, and the refusal names a package rather
  // than the reason -- so the drift is caught here, where the fix has a command.
  for (const section of ['dependencies', 'devDependencies', 'overrides']) {
    assert.deepEqual(
      root[section] ?? {},
      manifest[section] ?? {},
      `package-lock.json's ${section} is not package.json's`,
    );
  }
});

test('the peer conflict npm stops on is overridden', async () => {
  const manifest = await read('package.json');
  // Not "some override exists": this names the one that makes `npm ci` possible. Removing
  // it puts the ERESOLVE back, and the lockfile above would still look fine.
  assert.equal(
    manifest.overrides?.['@builder.io/vite-plugin-jsx-loc']?.vite,
    '$vite',
    '`npm install` fails with ERESOLVE without this override',
  );
  // pnpm reads `pnpm.overrides` and npm reads the top-level one; a pin that exists in only
  // one of them is two package managers resolving two different trees.
  const pnpmPins = manifest.pnpm?.overrides ?? {};
  for (const [target, version] of Object.entries(pnpmPins)) {
    const [parent, child] = target.split('>');
    if (!child) continue;
    assert.equal(
      manifest.overrides?.[parent]?.[child], version,
      `pnpm pins ${target} to ${version} and npm does not`,
    );
  }
});
