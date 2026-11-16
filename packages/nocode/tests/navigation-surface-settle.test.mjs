import test from 'node:test';
import assert from 'node:assert/strict';
import { readFile } from 'node:fs/promises';

import { sharedFile } from './paths.mjs';

test('navigation waits for a lazy View before reading its domain surface', async () => {
  const collector = await readFile(await sharedFile('scripts', 'browser-qa-collector.mjs'), 'utf8');

  assert.match(collector,
    /const surface = page\.locator[\s\S]{0,700}surface\.waitFor\(\{ state: 'visible', timeout: 2_000 \}\)/u);
});

test('an absent surface yields an empty action observation with the normal shape', async () => {
  const collector = await readFile(await sharedFile('scripts', 'browser-qa-collector.mjs'), 'utf8');

  assert.match(collector,
    /async function visibleBusinessActionTargets[\s\S]{0,400}return \{ targets: \[\], sources: \{\} \}/u);
});
