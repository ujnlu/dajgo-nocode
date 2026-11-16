import test from 'node:test';
import assert from 'node:assert/strict';
import { cp, mkdir, writeFile, rename, symlink } from 'node:fs/promises';
import path from 'node:path';
import { fileURLToPath, pathToFileURL } from 'node:url';
import { spawnSync } from 'node:child_process';

import { forgeFile, scratchDir } from './paths.mjs';
const forgeSource = await forgeFile();
const nocodeSource = fileURLToPath(new URL('../', import.meta.url));

async function fixture() {
  const root = await scratchDir('template-identity-');
  const assets = path.join(root, 'shared-assets');
  const app = path.join(root, 'app');
  await mkdir(path.join(assets, 'indexes'), { recursive: true });
  await mkdir(app);
  return { root, assets, app };
}

function key(module, method, app, assets) {
  const script = `import { ${method} } from ${JSON.stringify(pathToFileURL(module).href)}; console.log(await ${method}(${JSON.stringify(app)}));`;
  const child = spawnSync(process.execPath, ['--input-type=module', '-e', script], {
    encoding: 'utf8', env: { ...process.env, DAJGO_ASSETS_ROOT: assets, DAJGO_FORGE_ROOT: forgeSource },
  });
  assert.equal(child.status, 0, child.stderr);
  return child.stdout.trim();
}

test('forge own templates invalidate its production machine key and are a required root', async () => {
  const { root, assets, app } = await fixture();
  const forge = path.join(root, 'installed-forge');
  await cp(path.join(forgeSource, 'scripts'), path.join(forge, 'scripts'), { recursive: true });
  await cp(path.join(forgeSource, 'forge.mjs'), path.join(forge, 'forge.mjs'));
  const templates = path.join(forge, 'templates');
  await mkdir(templates);
  const file = path.join(templates, 'template.css');
  await writeFile(file, '.old {}');
  const current = () => key(path.join(forge, 'scripts/stages.mjs'), 'machineStaticVerifyKey', app, assets);
  const before = current();
  assert.match(before, /^[a-f0-9]{64}$/u);
  await writeFile(file, '.new {}');
  assert.notEqual(current(), before, 'only forge template content changed');
  await rename(templates, `${templates}.saved`);
  assert.equal(current(), 'null', 'missing own template root must fail closed');
  await symlink(path.join(root, 'absent'), templates);
  assert.equal(current(), 'null', 'unreadable own template root must fail closed');
});

test('nocode own template-fragment invalidates its production observation key and is required', async () => {
  const { root, assets, app } = await fixture();
  const nocode = path.join(root, 'installed-nocode');
  await mkdir(path.join(nocode, 'scripts/lib'), { recursive: true });
  for (const file of ['assets.mjs', 'observation-evidence.mjs']) {
    await cp(path.join(nocodeSource, 'scripts/lib', file), path.join(nocode, 'scripts/lib', file));
  }
  await cp(path.join(nocodeSource, 'nocode.mjs'), path.join(nocode, 'nocode.mjs'));
  const fragment = path.join(nocode, 'template-fragment');
  await mkdir(path.join(fragment, 'structures'), { recursive: true });
  await mkdir(path.join(fragment, 'view-renderer'));
  const file = path.join(fragment, 'structures/example.tsx');
  await writeFile(file, 'pick({en: "old"})');
  const current = () => key(path.join(nocode, 'scripts/lib/observation-evidence.mjs'), 'nocodeObservationKey', app, assets);
  const before = current();
  assert.match(before, /^[a-f0-9]{64}$/u);
  await writeFile(file, 'pick({en: "new", zh: "新"})');
  assert.notEqual(current(), before, 'only nocode fragment content changed');
  const afterStructures = current();
  await writeFile(path.join(fragment, 'view-renderer/example.tsx'), 'pick({en: "denied"})');
  assert.notEqual(current(), afterStructures, 'view-renderer additions are also observation inputs');
  await rename(fragment, `${fragment}.saved`);
  assert.equal(current(), 'null', 'missing own fragment root must fail closed');
  await symlink(path.join(root, 'absent'), fragment);
  assert.equal(current(), 'null', 'unreadable own fragment root must fail closed');
});
