import assert from 'node:assert/strict';
import { readFile } from 'node:fs/promises';
import test from 'node:test';

test('record names cannot impersonate create or update controls in a role projection', async () => {
  const source = await readFile(
    new URL('../packages/shared/scripts/browser-qa-collector.mjs', import.meta.url),
    'utf8',
  );
  const start = source.indexOf('const createVisible = activeView');
  const end = source.indexOf('// What the two capability checks above', start);
  const audit = source.slice(start, end);
  assert.equal((audit.match(/!element\.closest\('\[data-record-id\]'\)/gu) ?? []).length, 2);
  assert.equal((audit.match(/!element\.matches\('\[data-record-detail-target\]'\)/gu) ?? []).length, 2);
  assert.match(audit, /data-business-capability'\) === 'create'/u);
  assert.match(audit, /data-business-capability'\) === 'update'/u);
});
