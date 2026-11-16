import assert from 'node:assert/strict';
import test from 'node:test';
import { mkdir, rm, writeFile } from 'node:fs/promises';
import path from 'node:path';

import { rootMovedNote } from '../scripts/smoke.mjs';
import { withAcceptanceLock } from '../scripts/lib/acceptance-lock.mjs';
import { scratchDir } from './paths.mjs';

// 实测过一次：一次 `smoke` 跑到第四条流程时，整个 run root 被挪进了废纸篓。dev server 继续
// 服务着被挪走的那份，数据库跟着走了，于是这一趟报了 `profile-local-isolation` 和
// `persona-unbound` —— 它手上最锋利的两条判据，读起来都像发布级缺陷。11 分钟花在产品上，
// 之后才怀疑到目录。流水线里没有任何一步会挪 run root，所以这不该由它背；但说出来该由它做。
test('root 的 inode 变了：判据作废，块里点名是目录', () => {
  const note = rootMovedNote({ root: '1:100', contract: '1:101' }, { root: '1:200', contract: '1:201' });
  assert.match(note.detail, /same path, different/u);
  assert.match(note.verdicts, /not a statement about the product|Read nothing above/u);
  assert.match(note.decide, /nothing in this flow moves a run root/iu);
});

test('root 整个没了也算', () => {
  assert.ok(rootMovedNote({ root: '1:100', contract: '1:101' }, { root: null, contract: null }));
});

test('原地没动就什么都不说；开跑时就没有 root 的更不说', () => {
  const same = { root: '1:100', contract: '1:101' };
  assert.equal(rootMovedNote(same, { ...same }), null);
  assert.equal(rootMovedNote({ root: null, contract: null }, { root: '1:1', contract: null }), null);
});

// 锁在 `finally` 里 unlink，而锁文件就住在 app 自己的 `.data/` 下面 —— 目录没了，这一句
// 抛出去，替掉了整趟的返回值。那次事故的输出最后一行就是
// `ENOENT: ... unlink .nocode-acceptance.lock`，十条流程的证据被打扫干净的动作吞掉了。
test('收尾抛错不能替掉这趟的答案', async () => {
  const root = await scratchDir('nocode-lock-cleanup-');
  await mkdir(path.join(root, '.data'), { recursive: true });
  await writeFile(path.join(root, 'industry-placeholder'), '');
  const answer = await withAcceptanceLock(root, 'smoke', async () => {
    // 任务跑的中途，锁连同它的目录一起消失 —— 事故里是整个 run root 被挪走。
    await rm(path.join(root, '.data'), { recursive: true, force: true });
    return { status: 'ok', ran: 10 };
  });
  assert.deepEqual(answer, { status: 'ok', ran: 10 });
});
