import assert from 'node:assert/strict';
import { readFile } from 'node:fs/promises';
import test from 'node:test';

const shots = await readFile(new URL('../bench/shots.mjs', import.meta.url), 'utf8');
const orchestrator = await readFile(new URL('../bench/orchestrate.mjs', import.meta.url), 'utf8');
const collector = await readFile(
  new URL('../packages/shared/scripts/browser-qa-collector.mjs', import.meta.url),
  'utf8',
);

test('the acceptance orchestrator gives screenshots the generated application root', () => {
  assert.match(
    orchestrator,
    /bench\/shots\.mjs'[\s\S]{0,240}'--app', appRoot/u,
  );
});

test('screenshots enter each protected route as its preferred audit role', () => {
  assert.match(shots, /const appRoot = arg\('--app'\)/u);
  assert.match(shots, /loadContractExpectations: loadShotsContractExpectations/u);
  assert.match(shots, /loadEvalCredentials: loadShotsEvalCredentials/u);
  assert.match(shots, /activateRole: activateScreenshotRole/u);
  assert.match(shots, /await loadShotsEvalCredentials\(appRoot\)/u);
  assert.match(shots, /screenshotRoleForRoute\(expectations, route\)/u);
  assert.match(shots, /item\.routePath/u);
  assert.match(collector, /routePath: typeof view\?\.route/u);
  assert.match(shots, /await activateScreenshotRole\(page, role\)/u);
  assert.match(shots, /activeRole/u);
  assert.match(shots, /finalUrl/u);
});
