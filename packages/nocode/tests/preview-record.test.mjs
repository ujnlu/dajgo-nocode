// preview 被记在根里，`--restart` 之前把它停掉。
//
// `scaffold --restart` 把 `generated-app` 改名成 `generated-app.interrupted-N`。还活着的
// dev server 的当前目录跟着 inode 走，于是它继续开归档里的 `.data/app.sqlite`，而 Vite 按
// 绝对路径服务新的客户端文件。实测（`lsof -p <pid>` 的 cwd 指向 interrupted-3）：redomain
// 之后页面是新文案、数据是上一版领域的 6 家门店 6 道菜，其中 3 条画成空块——那次运行把它
// 读成渲染缺陷，查照片池、改生成源码、跑了两轮实验，十几分钟后才看见 cwd。
import assert from 'node:assert/strict';
import test from 'node:test';
import { mkdir, readFile, writeFile } from 'node:fs/promises';
import path from 'node:path';

import { PREVIEW_RECORD_PATH, recordedPreview, stopRecordedPreview } from '../scripts/preview.mjs';
import { scratchDir } from './paths.mjs';

async function withRecord(record) {
  const root = await scratchDir('nocode-preview-');
  await mkdir(path.join(root, path.dirname(PREVIEW_RECORD_PATH)), { recursive: true });
  await writeFile(path.join(root, PREVIEW_RECORD_PATH), JSON.stringify(record));
  return root;
}

const exists = async file => readFile(file, 'utf8').then(() => true).catch(() => false);

test('a root with no record has nothing to stop and says nothing', async () => {
  const root = await scratchDir('nocode-preview-');
  const stopped = [];
  assert.equal(await stopRecordedPreview(root, { stop: pid => stopped.push(pid) }), null);
  assert.deepEqual(stopped, []);
});

test('a recorded but dead pid is not signalled — only the record is cleared', async () => {
  // 记录里的 pid 已经不在了：没有东西可停，也没有什么值得说的。
  const root = await withRecord({ pid: 2 ** 30, url: 'http://127.0.0.1:4319' });
  const stopped = [];
  assert.equal(await recordedPreview(root, { alive: () => false }), null);
  assert.equal(await stopRecordedPreview(root, { stop: pid => stopped.push(pid) }), null);
  assert.deepEqual(stopped, []);
  assert.equal(await exists(path.join(root, PREVIEW_RECORD_PATH)), false);
});

test('a live recorded preview is stopped, named, and its record removed', async () => {
  // 这个进程自己：`kill(pid, 0)` 对它一定为真，而注入的 `stop` 让断言不必真发信号。
  const root = await withRecord({ pid: process.pid, url: 'http://127.0.0.1:4320' });
  const stopped = [];
  const progress = [];
  const result = await stopRecordedPreview(root, {
    onProgress: line => progress.push(line),
    stop: pid => stopped.push(pid),
  });
  assert.deepEqual(stopped, [process.pid]);
  assert.equal(result.url, 'http://127.0.0.1:4320');
  // 说出来的必须是原因，不是动作：一个只说「stopped」的行会被读成噪声。
  assert.match(progress.join('\n'), /database/u);
  assert.equal(await exists(path.join(root, PREVIEW_RECORD_PATH)), false);
});

test('an unreadable record is not a failure', async () => {
  const root = await scratchDir('nocode-preview-');
  await mkdir(path.join(root, path.dirname(PREVIEW_RECORD_PATH)), { recursive: true });
  await writeFile(path.join(root, PREVIEW_RECORD_PATH), '{ not json');
  assert.equal(await stopRecordedPreview(root, { stop: () => {} }), null);
});
