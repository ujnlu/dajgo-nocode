import assert from 'node:assert/strict';
import { readFile } from 'node:fs/promises';
import path from 'node:path';
import test from 'node:test';

const repoRoot = path.resolve(import.meta.dirname, '..');
const INSTALL_ROOTS = ['.dajgo', '.verdent', '.codex', '.claude'];

function resolutionChain(source) {
  return [...source.matchAll(/\$HOME\/(\.[a-z]+)\/skills\/dajago-app-template/gu)].map(
    match => match[1],
  );
}

test('the documented bootstrap resolves every supported install root', async () => {
  const skill = await readFile(path.join(repoRoot, 'SKILL.md'), 'utf8');

  assert.deepEqual(resolutionChain(skill), INSTALL_ROOTS);
});

// The generated preflight script reruns bootstrap on the user's machine, so a
// host missing from its chain fails there even though the documented command
// worked.
test('the generated preflight script resolves the same install roots', async () => {
  const bootstrap = await readFile(
    path.join(repoRoot, 'packages/shared/scripts/bootstrap-selection.mjs'),
    'utf8',
  );

  assert.deepEqual(resolutionChain(bootstrap), INSTALL_ROOTS);
});
