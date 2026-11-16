// business-rules 抛的非 tRPC 错误码（如 INVALID_ARGUMENT）在 router 处映射为 BAD_REQUEST，不再变成 500。
import assert from 'node:assert/strict';
import test from 'node:test';
import { readFile } from 'node:fs/promises';

test('executeRepositoryOperation maps an unknown DomainRepositoryError code to BAD_REQUEST', async () => {
  const source = await readFile(new URL('../../shared/ProviderAdapters/local-sqlite/server/manus-domain/router.ts', import.meta.url), 'utf8');
  assert.match(source, /const code = known\.has\(String\(error\.code\)\) \? error\.code : 'BAD_REQUEST';/u);
  assert.match(source, /throw new TRPCError\(\{ code: code as never, message: error\.message \}\);/u);
});
