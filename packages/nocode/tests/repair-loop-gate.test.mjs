// 第四次 verify 不跑 —— 在真实命令行上证明,不在函数上。
//
// `repairLoopStop()` 的单测在 `flow-log.test.mjs` 里,它们证明的是判据算得对。这份证明的是
// 另一件事:这道门**接上了**。两者之间隔着一段没有断言的路,而这个仓库刚在这段路上翻过车 ——
// 第一版把闸装在 `nocode.mjs` 的服务端 verify 分支里,判据算得完全正确,而 `verify` 照跑:
// 前面还有一个 `frontendCommand` 分派先接走了这个命令。手跑一次才看见,单测全绿。
//
// 所以这里跑的是真的 `node nocode.mjs verify`,断言的是两件事:它说了那句话,以及它**没有**
// 跑 verify —— 后者才是这道门的意义,一道跑完 6 分钟再拒绝的门等于没有。
import assert from 'node:assert/strict';
import test from 'node:test';
import { execFile } from 'node:child_process';
import { rm } from 'node:fs/promises';
import { promisify } from 'node:util';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { scratchDir } from './paths.mjs';
import { recordStage } from '../scripts/flow-log.mjs';

const run = promisify(execFile);
const ROOT = path.dirname(path.dirname(fileURLToPath(import.meta.url)));
const CLI = path.join(ROOT, 'nocode.mjs');

// 三次失败的 verify,每次 6m28s —— 一次实测运行的真实数字。
async function loopedRoot() {
  const root = await scratchDir('repair-loop-');
  const base = Date.now() - 40 * 60 * 1000;
  await recordStage(root, { command: 'brief', status: 'ok', ms: 500, endedAt: base });
  for (let round = 0; round < 3; round += 1) {
    await recordStage(root, { command: 'verify', status: 'fail', ms: 388_000, endedAt: base + (round + 1) * 500_000 });
  }
  return root;
}

// 退出码非零时 execFile 会 reject,而拒绝本身就是退出码 1 —— 两种结局都要拿到输出。
const capture = async args => run(process.execPath, [CLI, ...args], { cwd: ROOT })
  .catch(error => ({ stdout: error.stdout ?? '', stderr: error.stderr ?? '' }));

test('第四次 verify 被拦下,而且真的没有跑', { timeout: 120_000 }, async () => {
  const root = await loopedRoot();
  const { stdout, stderr } = await capture(['verify', root]);
  const all = stdout + stderr;
  assert.match(all, /NOCODE_REPAIR_LOOP/u, '第四次该被拒绝');
  assert.match(all, /失败 3 次/u);
  assert.match(all, /19m24s/u, '烧掉多少要是真数');
  // 这条是重点:verify 真跑起来会先读 delivery decision,而这个 scratch root 里没有,
  // 于是它一定会报 DELIVERY_REQUEST_UNREADABLE。那句话出现,就说明门根本没拦住。
  assert.doesNotMatch(all, /DELIVERY_REQUEST_UNREADABLE/u,
    'verify 被执行了 —— 这道门的意义是不付那笔钱,跑完再拒绝等于没有门');
  await rm(root, { recursive: true, force: true });
});

test('--again 放行一次,而且不解除这道门', { timeout: 120_000 }, async () => {
  const root = await loopedRoot();
  const again = await capture(['verify', root, '--again']);
  assert.doesNotMatch(again.stdout + again.stderr, /NOCODE_REPAIR_LOOP/u, '--again 该放行');

  // 一道没有出口的门会被绕开而不是被遵守;而一个能永久关掉门的出口等于没有门。
  const after = await capture(['verify', root]);
  assert.match(after.stdout + after.stderr, /NOCODE_REPAIR_LOOP/u, '下一次还要拦');
  await rm(root, { recursive: true, force: true });
});

test('没有循环的 run root 不受影响', { timeout: 120_000 }, async () => {
  const root = await scratchDir('repair-loop-clean-');
  await recordStage(root, { command: 'brief', status: 'ok', ms: 500, endedAt: Date.now() - 60_000 });
  const { stdout, stderr } = await capture(['verify', root]);
  assert.doesNotMatch(stdout + stderr, /NOCODE_REPAIR_LOOP/u,
    '一条对所有运行都开口的门说不出任何事');
  await rm(root, { recursive: true, force: true });
});
