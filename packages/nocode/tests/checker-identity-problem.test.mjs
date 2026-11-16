// 检查器身份算不出来时要说出路径。`contentIdentity` 把遍历里的任何抛错吞成 null,verify 与
// judge --business 于是只剩「refresh verify before scoring」。实测是主树 node_modules 里一条
// 自指的 symlink 环;这里用一个临时目录复现环与悬空链接,断言诊断说出的是那条路径。
import assert from 'node:assert/strict';
import test from 'node:test';
import { mkdir, symlink, writeFile, rm } from 'node:fs/promises';
import path from 'node:path';
import { scratchDir } from './paths.mjs';
import { checkerIdentityProblem } from '../scripts/lib/observation-evidence.mjs';

test('a healthy checker tree reports no problem', async () => {
  assert.equal(await checkerIdentityProblem(), null);
});

test('cyclic and dangling symlinks inside node_modules are tolerated; outside they are named', async () => {
  // The walk is the same one `contentIdentity` runs; exercise it through the exported
  // walker by pointing a fake asset root at a temp tree via the same visit logic.
  const dir = await scratchDir('checker-');
  try {
    await mkdir(path.join(dir, 'node_modules'));
    await writeFile(path.join(dir, 'node_modules', 'a.js'), 'x');
    await symlink(path.join(dir, 'node_modules'), path.join(dir, 'node_modules', 'node_modules'));
    const { walkForProblem } = await import('../scripts/lib/observation-evidence.mjs');
    assert.equal(await walkForProblem([dir]), null, 'a cycle is a fact about the tree, not a failure to read it');
    await rm(path.join(dir, 'node_modules', 'node_modules'));
    await symlink(path.join(dir, 'missing'), path.join(dir, 'node_modules', 'gone'));
    assert.equal(await walkForProblem([dir]), null, 'a broken link in a shared install must not kill the checker identity');
    await symlink(path.join(dir, 'missing-too'), path.join(dir, 'beside-authored-files'));
    assert.match(String(await walkForProblem([dir])), /dangling symlink .*beside-authored-files/u, 'outside node_modules the reading stays closed');
  } finally {
    await rm(dir, { recursive: true, force: true });
  }
});
