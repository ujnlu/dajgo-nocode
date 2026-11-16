// 按名字绑定的评测账号在那一行改名后仍能登录:第一次解析成功就记下行 id,名字对不上时按行 id 再试一次。
import assert from 'node:assert/strict';
import test from 'node:test';
import { readFile } from 'node:fs/promises';

const dir = new URL('../../shared/ProviderAdapters/local-sqlite/server/manus-domain/', import.meta.url);

test('the sign-in resolves through the remembered row id and writes it down on success', async () => {
  const router = await readFile(new URL('router.ts', dir), 'utf8');
  const helper = router.match(/function rememberedEvaluationActor[\s\S]+?\n\}/u)?.[0] ?? '';
  assert.match(helper, /SELECT entity, row_id FROM manus_eval_subjects WHERE identifier = \?/u);
  assert.match(helper, /subject: \{ \.\.\.account\.subject, id: remembered\.row_id \}/u, 'the remembered id goes through the same resolver');
  assert.match(helper, /INSERT OR REPLACE INTO manus_eval_subjects/u);
  assert.match(router, /const actor = rememberedEvaluationActor\(account\);/u, 'evalSignIn uses it');
  const database = await readFile(new URL('database.ts', dir), 'utf8');
  assert.match(database, /CREATE TABLE IF NOT EXISTS manus_eval_subjects \(\s*identifier TEXT PRIMARY KEY/u);
});
