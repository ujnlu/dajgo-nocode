import assert from 'node:assert/strict';
import { readFile } from 'node:fs/promises';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import test from 'node:test';

const ROOT = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..', '..', '..');

test('a create response publishes the initial password only to the one-time receipt host', async () => {
  const records = await readFile(path.join(ROOT, 'packages/forge/templates/web-db-user/client/src/business/records.ts'), 'utf8');
  const host = await readFile(path.join(ROOT, 'packages/nocode/template-fragment/structures/initial-password-receipt.tsx'), 'utf8');
  assert.match(records, /_initialPassword/u);
  assert.match(records, /publishInitialPassword/u);
  assert.match(host, /navigator\.clipboard/u);
  assert.match(host, /只显示一次|shown once/iu);
  assert.match(host, /data-business-utility="copy-initial-password"/u);
  assert.match(host, /data-business-utility="close-initial-password"/u);
  assert.doesNotMatch(host, /ActionButton|data-business-action/u);
  assert.doesNotMatch(records, /localStorage|sessionStorage/u);
});
