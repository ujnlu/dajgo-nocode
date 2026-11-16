import test from 'node:test';
import assert from 'node:assert/strict';
import { spawnSync } from 'node:child_process';
import { cp, mkdir } from 'node:fs/promises';
import path from 'node:path';
import { pathToFileURL } from 'node:url';
import { forgeFile, scratchDir } from './paths.mjs';

test('frontend preview resolves its real vendored dependency outside the source checkout', async () => {
  const root = await scratchDir('nocode-preview-install-');
  const installed = path.join(root, 'dajgo-nocode');
  await mkdir(path.join(installed, 'scripts/lib'), { recursive: true });
  await mkdir(path.join(installed, 'vendor/dajgo-forge/scripts'), { recursive: true });
  for (const file of ['frontend-preview.mjs', 'lib/assets.mjs']) {
    await cp(new URL(`../scripts/${file}`, import.meta.url), path.join(installed, 'scripts', file));
  }
  for (const file of ['forge.mjs', 'scripts/preview.mjs']) {
    await cp(await forgeFile(file), path.join(installed, 'vendor/dajgo-forge', file));
  }
  const env = { ...process.env };
  delete env.DAJGO_FORGE_ROOT;
  delete env.DAJGO_ASSETS_ROOT;
  const entry = pathToFileURL(path.join(installed, 'scripts/frontend-preview.mjs')).href;
  const run = spawnSync(process.execPath, ['--input-type=module', '-e', `
    import assert from 'node:assert/strict';
    const { previewFrontend } = await import(${JSON.stringify(entry)});
    for (const port of [0, -1, 65536, NaN, 4.5]) {
      await assert.rejects(() => previewFrontend('/unused', { port }), /integer/);
    }
  `], { cwd: root, env, encoding: 'utf8', timeout: 10000 });
  assert.equal(run.status, 0, run.stderr || String(run.error ?? 'preview import failed'));
});
