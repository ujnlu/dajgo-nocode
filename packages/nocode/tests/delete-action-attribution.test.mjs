import test from 'node:test';
import assert from 'node:assert/strict';
import { sharedFile } from './paths.mjs';

const { recordDeleteControlSelectors } = await import(
  await sharedFile('scripts', 'browser-qa-collector.mjs'),
);

test('a destructive action can be attributed without duplicating the rendered record marker', () => {
  const selectors = recordDeleteControlSelectors('record-42');

  assert.ok(
    selectors.includes('[data-record-action-for="record-42"][data-business-action="delete"]'),
    'time-surface agenda actions need a record-scoped selector of their own',
  );
  assert.ok(
    selectors.includes('[data-record-action-for="record-42"] [data-business-action="delete"]'),
    'the marker may live on the repeated action group rather than the button itself',
  );
});
