// 生成器故意写出的空探针文件，不该被读成「测挂了」。
import test from 'node:test';
import assert from 'node:assert/strict';
import { readFile } from 'node:fs/promises';
import path from 'node:path';
import { fileURLToPath } from 'node:url';

const here = path.dirname(fileURLToPath(import.meta.url));
const VERIFY = path.join(here, '..', 'scripts', 'verify.mjs');

test('vitest 带 --passWithNoTests 跑', async () => {
  const text = await readFile(VERIFY, 'utf8');
  assert.match(text, /\['run', '--passWithNoTests'\]/u,
    '没有断言的文件是生成器的一个决定，不是一次失败');
});

test('数不出断言条数时说清是「没有断言」而不是「? 条全过」', async () => {
  const text = await readFile(VERIFY, 'utf8');
  const at = text.indexOf('detail: counted');
  assert.ok(at > 0, '两种情况要分开说');
  const block = text.slice(at, at + 420);
  assert.match(block, /没有断言/u);
  assert.match(block, /也不是证据/u, '空探针不是通过的证据，这句必须留着');
});
