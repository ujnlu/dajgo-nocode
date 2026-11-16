import test from 'node:test';
import assert from 'node:assert/strict';
import { readFile } from 'node:fs/promises';

import { sharedFile } from './paths.mjs';

test('mobile stacked fields bind to the value cell that owns their label', async () => {
  const collector = await readFile(await sharedFile('scripts', 'browser-qa-collector.mjs'), 'utf8');

  assert.match(collector, /closest\('\[data-field-value\]'\)/u);
  assert.match(collector, /stackedValueHasContent/u,
    'a stacked label alone must not be mistaken for its field value');
});

test('a narrow calendar may expose its compact agenda instead of a clipped week grid', async () => {
  const collector = await readFile(await sharedFile('scripts', 'browser-qa-collector.mjs'), 'utf8');

  assert.match(collector, /viewportName === 'mobile'[\s\S]{0,300}data-time-agenda/u);
});
