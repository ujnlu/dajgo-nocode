import assert from 'node:assert/strict';
import { readFile } from 'node:fs/promises';
import test from 'node:test';
import { sharedFile } from './paths.mjs';

test('签署迁移会为声明过的标准证据字段补值', async () => {
  const repository = await readFile(await sharedFile(
    'ProviderAdapters/local-sqlite/server/manus-domain/repository.ts'), 'utf8');
  assert.match(repository, /declared\.has\('signerName'\)/u);
  assert.match(repository, /transitionInput\.signerTitle = actor\.role/u);
  assert.match(repository, /transitionInput\.signedAt = new Date\(\)\.toISOString\(\)/u);
});
