import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { resolve } from 'node:path';
import test from 'node:test';

const repoRoot = resolve(import.meta.dirname, '..');
const read = file => readFileSync(resolve(repoRoot, file), 'utf8');

test('the design reference screenshot never leaks into generated product code', () => {
  const compiler = read('packages/shared/scripts/compile-contract-app.mjs');
  assert.equal(
    compiler.includes('visual-reference.webp'),
    false,
    'compile-contract-app must not use the reference screenshot as a runtime asset (fallbackImage/hero background)',
  );
});

test('scaffold copies the reference image for evidence only, not as a served asset', () => {
  const scaffold = read('packages/shared/scripts/create-vite-app.mjs');
  assert.match(scaffold, /industryOutput, 'visual-reference\.webp'/u, 'evidence copy must remain');
  assert.equal(
    scaffold.includes('client/public/industry'),
    false,
    'the reference image must not be copied into client/public',
  );
});

test('bootstrap exposes the reference image to the model at Discover', () => {
  const bootstrap = read('packages/shared/scripts/bootstrap-selection.mjs');
  assert.match(bootstrap, /industry\/visual-reference\.webp/u);
  assert.match(
    bootstrap,
    /allowedReads: \[batchBriefPath, batchResponsePath, \.\.\.visualReferences\.map/u,
    'reference images must be declared in allowedReads so viewing them is legal',
  );
  assert.match(bootstrap, /adopt, adapt, or ignore/u, 'the viewing instruction must demand a recorded decision');
});
