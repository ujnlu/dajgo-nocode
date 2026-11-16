// nocode 自己加的门，名字不能和 forge 的门撞。
//
// 实测撞过一次：新写的文档语言门取名 `locale`，而 forge 的 `authored-locale.mjs` 早就有
// 一道 `locale` 门（查的是页面里手写的外文字符，完全是另一个问题）。一次真实 verify 的
// results 里于是出现两行 `"gate":"locale"`，而本仓库有多处按 gate 名索引——`verify.mjs`
// 自己的 `failedGates`、forge repair 的分组。撞名不会报错，只会让两个问题变成一个。
import assert from 'node:assert/strict';
import { readFile, readdir } from 'node:fs/promises';
import path from 'node:path';
import test from 'node:test';
import { fileURLToPath } from 'node:url';
import { forgeRoot } from '../scripts/lib/assets.mjs';

const ROOT = path.dirname(path.dirname(fileURLToPath(import.meta.url)));
const GATE = /gate:\s*'([a-z][a-z0-9-]*)'/gu;

async function gateNamesIn(dir) {
  const names = new Set();
  for (const entry of await readdir(dir, { withFileTypes: true })) {
    if (!entry.isFile() || !entry.name.endsWith('.mjs')) continue;
    const source = await readFile(path.join(dir, entry.name), 'utf8');
    for (const match of source.matchAll(GATE)) names.add(match[1]);
  }
  return names;
}

test('nocode 自己的门名和 forge 的门名不重叠', async () => {
  const mine = await gateNamesIn(path.join(ROOT, 'scripts'));
  assert.ok(mine.size > 0, '前提：nocode 确实自己加了门，否则这条测试什么也没测');
  const theirs = await gateNamesIn(path.join(await forgeRoot(), 'scripts'));
  assert.ok(theirs.size > 5, `前提：应当读到 forge 的门名，实际只有 ${theirs.size} 个——路径或形状变了`);
  const collisions = [...mine].filter(name => theirs.has(name));
  assert.deepEqual(collisions, [], `与 forge 的门重名：${collisions.join('、')}`);
});
