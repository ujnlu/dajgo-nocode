// `autonumber` is stored in either of the two shapes the server itself allocates: a bare
// integer for an empty column, or the existing column's prefix plus a numeric tail. The
// logical storage type is `integer`, so the generic numeric validator must not reject the
// prefixed shape the allocator just produced.
import assert from 'node:assert/strict';
import { readFile } from 'node:fs/promises';
import test from 'node:test';

import { sharedFile } from './paths.mjs';

const source = await readFile(await sharedFile(
  'ProviderAdapters/local-sqlite/server/manus-domain/field-values.ts'), 'utf8');

test('自动编号校验接受服务端自己分配的两种形状', () => {
  assert.match(source, /field\.sourceType\s*===\s*['"]autonumber['"]/u,
    '校验必须先认出自动编号，不能只看它的 logicalType=integer');
  assert.match(source, /AUTONUMBER_SHAPE\.test\(String\(value\)\)/u,
    '带前缀的单号必须按分配器自己的形状校验');
  assert.match(source, /Number\.isSafeInteger\(value\)/u,
    '空列第一个分配出来的裸整数也要通过');
});
