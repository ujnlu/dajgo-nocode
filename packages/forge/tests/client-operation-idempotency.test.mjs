import assert from 'node:assert/strict';
import path from 'node:path';
import { fileURLToPath, pathToFileURL } from 'node:url';
import test from 'node:test';

const ROOT = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..', '..', '..');
const modulePath = path.join(ROOT, 'packages/forge/templates/web-db-user/client/src/business/operation-idempotency.ts');

test('an ambiguous retry reuses its operation key until a definitive result settles it', async () => {
  const { ClientOperationKeys } = await import(pathToFileURL(modulePath).href);
  let serial = 0;
  const keys = new ClientOperationKeys(() => `key-${++serial}`);
  assert.equal(keys.for('Order:o-1:cancel:1'), 'key-1');
  assert.equal(keys.for('Order:o-1:cancel:1'), 'key-1');
  keys.settle('Order:o-1:cancel:1', false);
  assert.equal(keys.for('Order:o-1:cancel:1'), 'key-1');
  keys.settle('Order:o-1:cancel:1', true);
  assert.equal(keys.for('Order:o-1:cancel:1'), 'key-2');
});
