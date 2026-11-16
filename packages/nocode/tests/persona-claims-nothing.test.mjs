// 一行都没认领，而契约里有按行限定的角色 —— 那些角色的每一页都会是空的，而 `claimed: 0`
// 在「本来就没有这种角色」和「有，但读不到东西」之间是分不开的。
import test from 'node:test';
import assert from 'node:assert/strict';
import { readFile } from 'node:fs/promises';
import path from 'node:path';
import { fileURLToPath } from 'node:url';

const here = path.dirname(fileURLToPath(import.meta.url));
const SOURCE = path.join(here, '..', 'scripts', 'lib', 'seed-replay.mjs');

test('按行限定的角色名单读的是同一份 policies', async () => {
  const text = await readFile(SOURCE, 'utf8');
  const at = text.indexOf('const scopedRoles');
  assert.ok(at > 0, '名单要算出来');
  const block = text.slice(at, text.indexOf('const ownership', at));
  assert.match(block, /domainPlan\.policies/u, '读的是 personaOwnershipPlan 用的同一份');
  assert.match(block, /'read', 'update', 'delete'/u, '按行限定就是这三个动词上的表达式');
});

test('claimed 为 0 且存在按行限定的角色时才出警告，并给出删库的修法', async () => {
  const text = await readFile(SOURCE, 'utf8');
  const at = text.indexOf('personaOwnership: {');
  const block = text.slice(at, at + 1600);
  assert.match(block, /ownership\.claims\.length === 0 && scopedRoles\.length > 0/u,
    '两个条件都要，缺一个这条警告就会对正常产品乱响');
  assert.match(block, /app\.sqlite/u, '修法要说到删库');
  assert.match(block, /重启服务本身不够/u, '要说清为什么重启不管用');
});
