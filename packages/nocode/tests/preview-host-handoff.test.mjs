// 打开地址的顺序：宿主 app 先，系统浏览器只是兜底。
//
// 宿主（Verdent 这类）有自己的 `open_in_browser` 工具，能把页面开在 app 里面，那是模型才
// 调得到的；脚本默认不开，把地址和顺序交回去。`--open` 直接开系统浏览器，`--no-open` 什么
// 都不开。`nocode open <root>` 是兜底：读上一次 preview 记下的地址去开。
import assert from 'node:assert/strict';
import test from 'node:test';
import { mkdir, writeFile } from 'node:fs/promises';
import path from 'node:path';

import { scratchDir } from './paths.mjs';

import { browserHandoff, openPreview, PREVIEW_RECORD_PATH } from '../scripts/preview.mjs';

const URL = 'http://127.0.0.1:4347/sign-in?identifier=admin&passcode=x';

test('the default hands the URL to the host and opens nothing here', async () => {
  const calls = [];
  const result = await browserHandoff(URL, 'host', async url => { calls.push(url); return { opened: true, via: 'open' }; });
  assert.deepEqual(calls, []);
  assert.equal(result.opened, false);
  assert.equal(result.url, URL);
  assert.equal(result.deferredTo, 'host');
  assert.match(result.reason, /open_in_browser/u);
  assert.match(result.reason, /nocode open <root>/u);
});

test('--open launches the system browser at once; --no-open opens nothing', async () => {
  const calls = [];
  const opened = await browserHandoff(URL, true, async url => { calls.push(url); return { opened: true, via: 'xdg-open' }; });
  assert.deepEqual(calls, [URL]);
  assert.deepEqual(opened, { opened: true, via: 'xdg-open', url: URL });
  const off = await browserHandoff(URL, false, async () => { throw new Error('must not be called'); });
  assert.deepEqual(off, { opened: false, url: URL, reason: '--no-open' });
});

test('a launcher that throws is opened: false with the reason, never a failure', async () => {
  const result = await browserHandoff(URL, true, async () => { throw new Error('ENOENT'); });
  assert.equal(result.opened, false);
  assert.match(result.reason, /ENOENT/u);
});

test('`open` reads the address the last preview recorded and opens that', async () => {
  const root = await scratchDir('nocode-open-');
  await mkdir(path.join(root, path.dirname(PREVIEW_RECORD_PATH)), { recursive: true });
  // 自己的 pid：记录只在进程还活着时算数。
  await writeFile(path.join(root, PREVIEW_RECORD_PATH), JSON.stringify({
    schemaVersion: 1, pid: process.pid, url: 'http://127.0.0.1:4347', browserUrl: URL,
  }));
  const calls = [];
  const result = await openPreview(root, { openUrl: async url => { calls.push(url); return { opened: true, via: 'open' }; } });
  assert.deepEqual(calls, [URL]);
  assert.equal(result.status, 'ok');
  assert.equal(result.url, URL);
  const direct = await openPreview(root, { url: 'http://example.test/x', openUrl: async url => ({ opened: true, via: 'open', seen: url }) });
  assert.equal(direct.url, 'http://example.test/x');
});

test('`open` on a root with no recorded preview is blocked, not thrown', async () => {
  const root = await scratchDir('nocode-open-none-');
  const result = await openPreview(root, { openUrl: async () => { throw new Error('must not be called'); } });
  assert.equal(result.status, 'blocked');
  assert.match(result.reason, /nocode preview <root>/u);
  const dead = await scratchDir('nocode-open-dead-');
  await mkdir(path.join(dead, 'forge'), { recursive: true });
  await writeFile(path.join(dead, PREVIEW_RECORD_PATH), JSON.stringify({ schemaVersion: 1, pid: 2 ** 22 - 1, url: 'http://127.0.0.1:1' }));
  assert.equal((await openPreview(dead, { openUrl: async () => ({ opened: true }) })).status, 'blocked');
});
