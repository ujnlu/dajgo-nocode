import assert from 'node:assert/strict';
import { mkdir, mkdtemp, readFile, rm, writeFile } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import test from 'node:test';
import {
  GENERATED_QUALITY_SCRIPTS,
  syncGeneratedQualityScripts,
} from '../packages/shared/scripts/generated-quality-scripts.mjs';

// Generated quality-script import closure (SOURCES.md): every sibling module
// a copied quality script imports, transitively, must itself be in the copy
// list — otherwise the copied verifier crashes with ERR_MODULE_NOT_FOUND
// inside the generated app. This reproduced in production when
// placeholder-copy.mjs was extracted without being added to the list.

const scriptsRoot = path.resolve(
  path.dirname(fileURLToPath(import.meta.url)),
  '../packages/shared/scripts',
);

const RELATIVE_IMPORT = /(?:^|\n)\s*(?:import|export)[^'"\n]*from\s*['"](\.\/[^'"]+)['"]/gu;

test('the quality copy list is import-closed over sibling modules', async () => {
  const listed = new Set(GENERATED_QUALITY_SCRIPTS);
  const visited = new Set();
  const missing = new Map();
  const queue = [...GENERATED_QUALITY_SCRIPTS];
  while (queue.length > 0) {
    const scriptName = queue.pop();
    if (visited.has(scriptName)) continue;
    visited.add(scriptName);
    const source = await readFile(path.join(scriptsRoot, scriptName), 'utf8');
    for (const match of source.matchAll(RELATIVE_IMPORT)) {
      const target = match[1].replace(/^\.\//u, '');
      if (!listed.has(target)) {
        missing.set(target, scriptName);
      } else {
        queue.push(target);
      }
    }
  }
  assert.deepEqual(
    [...missing.entries()].map(([target, from]) => `${target} (imported by ${from})`),
    [],
    'add these modules to GENERATED_QUALITY_SCRIPTS',
  );
});

test('sync heals an existing generated app and skips non-apps', async () => {
  const appRoot = await mkdtemp(path.join(tmpdir(), 'dajgo-quality-sync-'));
  try {
    // No .manus/quality directory: not a generated app, nothing to sync.
    const skipped = await syncGeneratedQualityScripts(appRoot, scriptsRoot);
    assert.equal(skipped.synced, false);

    // An app with a stale, incomplete copy set gets the full current set.
    await mkdir(path.join(appRoot, '.manus/quality'), { recursive: true });
    await writeFile(path.join(appRoot, '.manus/quality/verify-generated-app.mjs'), 'stale\n');
    const healed = await syncGeneratedQualityScripts(appRoot, scriptsRoot);
    assert.equal(healed.synced, true);
    const refreshed = await readFile(
      path.join(appRoot, '.manus/quality/verify-generated-app.mjs'),
      'utf8',
    );
    assert.notEqual(refreshed, 'stale\n');
    await readFile(path.join(appRoot, '.manus/quality/placeholder-copy.mjs'), 'utf8');
  } finally {
    await rm(appRoot, { force: true, recursive: true });
  }
});
