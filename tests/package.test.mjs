import assert from 'node:assert/strict';
import { execFileSync } from 'node:child_process';
import { existsSync, readFileSync } from 'node:fs';
import { resolve } from 'node:path';
import test from 'node:test';

const repoRoot = resolve(import.meta.dirname, '..');

test('standalone Skill validates without Dajgo Deck paths', () => {
  const output = execFileSync(process.execPath, ['scripts/validate.mjs'], {
    cwd: repoRoot,
    encoding: 'utf8',
  });

  assert.match(output, /validated standalone Skill/u);
});

test('build emits an installable dajago-app-template archive', () => {
  execFileSync(process.execPath, ['scripts/build.mjs'], {
    cwd: repoRoot,
    encoding: 'utf8',
  });

  const archive = resolve(repoRoot, 'dist/dajago-app-template.zip');
  const checksum = `${archive}.sha256`;
  assert.equal(existsSync(archive), true);
  assert.equal(existsSync(checksum), true);
  assert.match(readFileSync(checksum, 'utf8'), /^[a-f0-9]{64}  dajago-app-template\.zip\n$/u);

  // One path per line for ~10k entries is past the 1MB `maxBuffer` default, and
  // `execFileSync` reports that as `ENOBUFS` with no listing at all.
  const listing = execFileSync('unzip', ['-Z1', archive], { encoding: 'utf8', maxBuffer: 64 * 1024 * 1024 });
  assert.match(listing, /^dajago-app-template\/SKILL\.md$/mu);
  // A symlink cycle in the checkout once shipped as 21 nested copies of playwright-core
  // (32.2MB / 9,906 entries for a 10.6MB / 3,046 archive). The build refuses links by name;
  // this reads the archive itself so the refusal cannot quietly stop working.
  assert.doesNotMatch(listing, /node_modules\/node_modules\//u, 'no nested node_modules may ship');
  assert.equal((listing.match(/playwright-core\/package\.json$/gmu) ?? []).length, 1, 'exactly one playwright-core');
  assert.match(listing, /^dajago-app-template\/dajgo\.mjs$/mu);
  assert.match(listing, /^dajago-app-template\/agents\/openai\.yaml$/mu);
  assert.match(listing, /^dajago-app-template\/assets\/manus-web-dev\/scripts\/bootstrap-selection\.mjs$/mu);
  assert.match(listing, /^dajago-app-template\/assets\/manus-web-dev\/indexes\/manus-industry-index\.jsonl\.gz$/mu);
  assert.match(listing, /^dajago-app-template\/assets\/manus-web-dev\/node_modules\/playwright-core\/package\.json$/mu);
  // The collector drives headless Chromium and never opens the trace viewer, the HTML
  // report or the codegen recorder, so their UI bundles and the .d.ts files are 4.5MB of
  // an 8.5MB dependency that nothing in an installed Skill reads.
  assert.doesNotMatch(listing, /playwright-core\/lib\/vite\//u);
  assert.doesNotMatch(listing, /playwright-core\/types\//u);
  // What the launch path does load stays, or browser QA has no driver at all.
  assert.match(listing, /^dajago-app-template\/assets\/manus-web-dev\/node_modules\/playwright-core\/lib\/server\//mu);
  assert.match(listing, /^dajago-app-template\/assets\/manus-web-dev\/node_modules\/playwright-core\/lib\/client\//mu);
  assert.match(listing, /playwright-core\/lib\/generated\/injectedScriptSource\.js$/mu);
  assert.match(listing, /^dajago-app-template\/assets\/manus-web-dev\/BusinessComponents\//mu);
  assert.match(listing, /^dajago-app-template\/assets\/manus-web-dev\/BusinessComponents\/registry\/semantic-aliases\.json$/mu);
  for (const template of ['web-static', 'web-db-user']) {
    for (const primitive of ['table', 'dialog', 'select', 'tabs', 'form']) {
      assert.match(
        listing,
        new RegExp(`^dajago-app-template/assets/manus-web-dev/templates/${template}/client/src/components/ui/${primitive}\\.tsx$`, 'mu'),
        `template ${template} must ship the ${primitive} primitive`,
      );
    }
  }
  assert.doesNotMatch(listing, /BusinessCompents/u);
  assert.doesNotMatch(listing, /^dajago-app-template\/assets\/manus-web-dev\/BusinessComponents\/examples\//mu);
  assert.doesNotMatch(listing, /(?:^|\/)tests\//u);
  assert.doesNotMatch(listing, /(?:^|\/)scripts\/(?:build|validate)\.mjs$/u);
});
