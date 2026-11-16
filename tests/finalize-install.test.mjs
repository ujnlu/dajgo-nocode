import assert from 'node:assert/strict';
import { mkdir, mkdtemp, rm, writeFile } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import path from 'node:path';
import test from 'node:test';
import {
  checkManusApp,
  hasInstalledDependencies,
} from '../packages/shared/scripts/manus-app-workflow.mjs';

async function makeInstalledApp({ testScript, withTestBinary }) {
  const appRoot = await mkdtemp(path.join(tmpdir(), 'dajgo-install-'));
  await mkdir(path.join(appRoot, 'node_modules/.bin'), { recursive: true });
  await writeFile(path.join(appRoot, 'node_modules/.modules.yaml'), 'hoistPattern: []\n');
  await writeFile(
    path.join(appRoot, 'package.json'),
    `${JSON.stringify({
      name: 'app',
      packageManager: 'pnpm@10.4.1',
      scripts: { ...(testScript ? { test: testScript } : {}), build: 'vite build' },
    })}\n`,
  );
  if (withTestBinary) {
    await writeFile(path.join(appRoot, 'node_modules/.bin/vitest'), '#!/bin/sh\n');
  }
  return appRoot;
}

test('a node_modules missing the test runner binary triggers reinstall', async () => {
  const appRoot = await makeInstalledApp({ testScript: 'vitest run', withTestBinary: false });
  try {
    assert.equal(
      await hasInstalledDependencies(appRoot),
      false,
      'stale install without the vitest binary must reinstall before pnpm test runs',
    );
  } finally {
    await rm(appRoot, { force: true, recursive: true });
  }
});

test('an install with the test runner binary is accepted', async () => {
  const appRoot = await makeInstalledApp({ testScript: 'vitest run', withTestBinary: true });
  try {
    assert.equal(await hasInstalledDependencies(appRoot), true);
  } finally {
    await rm(appRoot, { force: true, recursive: true });
  }
});

test('system commands and missing test scripts never force a reinstall', async () => {
  for (const testScript of [undefined, 'node scripts/test.mjs', 'NODE_ENV=test vitest run']) {
    const appRoot = await makeInstalledApp({ testScript, withTestBinary: false });
    try {
      assert.equal(
        await hasInstalledDependencies(appRoot),
        true,
        `script ${JSON.stringify(testScript)} must not require a .bin entry`,
      );
    } finally {
      await rm(appRoot, { force: true, recursive: true });
    }
  }
});

// `check verify` spawns the generated app's own quality script, which imports
// typescript from the app's node_modules. The install guard only wrapped the pnpm
// command categories, so a recovery route into verify on a never-installed app died
// with `Cannot find package 'typescript'` -- reported as the product's defect, with no
// repair that could ever clear it.
test('check verify installs the app dependencies before running the verifier', async () => {
  const appRoot = await mkdtemp(path.join(tmpdir(), 'dajgo-check-install-'));
  const ran = [];
  try {
    await writeFile(
      path.join(appRoot, 'package.json'),
      `${JSON.stringify({ name: 'app', packageManager: 'pnpm@10.4.1', scripts: {} })}\n`,
    );

    const result = await checkManusApp({
      appRoot,
      category: 'verify',
      runCommand: async ({ name }) => {
        ran.push(name);
        return { exitCode: 0, output: '' };
      },
      operations: {
        verify: () => {
          ran.push('verify');
          return { status: 'passed' };
        },
      },
    });

    assert.equal(result.status, 'passed');
    assert.deepEqual(ran, ['install', 'verify'], 'the install must precede the verifier');
  } finally {
    await rm(appRoot, { force: true, recursive: true });
  }
});

test('an already installed app runs verify without a second install', async () => {
  const appRoot = await makeInstalledApp({ testScript: 'vitest run', withTestBinary: true });
  const ran = [];
  try {
    const result = await checkManusApp({
      appRoot,
      category: 'verify',
      runCommand: async ({ name }) => {
        ran.push(name);
        return { exitCode: 0, output: '' };
      },
      operations: { verify: () => ({ status: 'passed' }) },
    });

    assert.equal(result.status, 'passed');
    assert.deepEqual(ran, []);
  } finally {
    await rm(appRoot, { force: true, recursive: true });
  }
});
