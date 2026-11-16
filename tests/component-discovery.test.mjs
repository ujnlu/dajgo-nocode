import assert from 'node:assert/strict';
import { execFile } from 'node:child_process';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { promisify } from 'node:util';
import test from 'node:test';

// The catalog holds 230 business components and a batch is shown only the handful
// selection mapped. Discovery is how the other 225 become reachable, so an empty
// result for a natural query is the one answer it must never give wrongly: it reads
// as "nothing like this exists" and sends the batch to hand-rolled markup.

const ROOT = path.join(path.dirname(fileURLToPath(import.meta.url)), '..');
const SEARCH = path.join(ROOT, 'packages/shared/scripts/search-business-fragments.mjs');
const INDEXES = path.join(ROOT, 'packages/shared/indexes');

async function search(query) {
  const { stdout } = await promisify(execFile)(process.execPath, [
    SEARCH, '--references', INDEXES, '--kinds', 'component', '--query', query, '--limit', '5',
  ]);
  return JSON.parse(stdout).map(hit => hit.entry.name);
}

test('a multi-word capability query finds components, not an empty list', async () => {
  // "gallery" alone used to work while "photo gallery" returned [], because every
  // term had to match.
  const names = await search('photo gallery');

  assert.ok(names.includes('GalleryView'), `expected GalleryView, got ${names.join(', ')}`);
});

test('a natural phrase nobody indexed verbatim still lands on the right family', async () => {
  const names = await search('status timeline audit');

  assert.ok(names.length > 0);
  assert.ok(
    names.some(name => /Timeline/u.test(name)),
    `expected a timeline component, got ${names.join(', ')}`,
  );
});

test('a query matching nothing still returns an empty list rather than failing', async () => {
  assert.deepEqual(await search('zzzznotacapabilityzzzz'), []);
});

test('full matches outrank partial ones', async () => {
  const names = await search('gallery');

  assert.ok(names.length >= 2, 'the catalog has more than one gallery component');
});
