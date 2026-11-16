// 交出去的地址，服务的必须是这个 app。
//
// `startPreview` 交还的是它**请求**的端口，不是它**守住**的端口。一台跑着多个会话的机器上，
// 进程起来、绑上、随后死掉，端口被别人接管——而记录里 `shifted: false`、URL 照旧写着那个
// 端口。之后每一道浏览器判据都对着别人的产品打分，且没有任何一处会说话。
//
// 实测（2026-09-05）：`judge --url` 给出 55 分和 8 条 emptyState，查下来那个端口上跑的是
// `/tmp/nocode-eval-run/`——一个并行会话的产品。换端口重启并核对身份后，真实分数是 100。
// **两个数都「成功」，只有一个是关于这个产品的。**
import assert from 'node:assert/strict';
import test from 'node:test';

import { confirmServesThisApp } from '../scripts/preview.mjs';
// 自己 mkdtemp 的目录没人回收——一次 `npm test` 就往 /tmp 里留一个。scratchDir 在进程退出时扫掉。
import { scratchDir } from './paths.mjs';

const holders = rows => async () => rows;

test('监听 pid 就是刚起的那个 —— 认', async () => {
  const verdict = await confirmServesThisApp('/tmp/mine/generated-app',
    { url: 'http://127.0.0.1:4310', port: 4310, pid: 900 },
    holders([{ port: 4310, pid: 900, cwd: '/somewhere/else' }]));
  assert.deepEqual(verdict, { status: 'own', pid: 900, by: 'pid' });
});

test('dev server fork 之后 pid 对不上，靠 cwd 认 —— 两条判据是「或」不是「与」', async () => {
  // 实测：`startPreview` 交还 pid 4107638，端口上监听的是 4107654。只比 pid 会把自己的
  // 服务判成别人的，然后每一次 preview 都硬失败。
  const root = await scratchDir('preview-own-');
  const verdict = await confirmServesThisApp(root,
    { url: 'http://127.0.0.1:4310', port: 4310, pid: 4107638 },
    holders([{ port: 4310, pid: 4107654, cwd: root }]));
  assert.deepEqual(verdict, { status: 'own', pid: 4107654, by: 'cwd' });
});

test('端口上是别人的产品 —— 判 foreign，调用方必须停下', async () => {
  const verdict = await confirmServesThisApp('/tmp/nc3/app/generated-app',
    { url: 'http://127.0.0.1:4310', port: 4310, pid: 900 },
    holders([{ port: 4310, pid: 4321, cwd: '/tmp/nocode-eval-run/app/generated-app' }]));
  assert.equal(verdict.status, 'foreign');
  assert.equal(verdict.pid, 4321);
  assert.match(verdict.cwd, /nocode-eval-run/u);
});

test('没有 lsof、或端口上没人 —— 说「没核实」，不说「核实过了」', async () => {
  // 缺证据不是通过。这条是 `absence-of-evidence-false-green` 的同一条：一个恒为 `own`
  // 的判据等于没有判据。
  const missing = await confirmServesThisApp('/tmp/mine/generated-app',
    { url: 'http://127.0.0.1:4310', port: 4310, pid: 900 }, async () => null);
  assert.equal(missing.status, 'unverified');
  assert.match(missing.why, /lsof/u);

  const empty = await confirmServesThisApp('/tmp/mine/generated-app',
    { url: 'http://127.0.0.1:4310', port: 4310, pid: 900 }, holders([]));
  assert.equal(empty.status, 'unverified');
  assert.match(empty.why, /4310/u);

  const noPort = await confirmServesThisApp('/tmp/mine/generated-app', { url: 'not-a-url' },
    holders([{ port: 4310, pid: 1, cwd: '/x' }]));
  assert.equal(noPort.status, 'unverified');
});

test('`unverified` 不会被当成 foreign 而把正常运行拦下来', async () => {
  // 一台没有 `lsof` 的机器上，preview 必须照旧可用——只是不声称核实过。
  const verdict = await confirmServesThisApp('/tmp/mine/generated-app',
    { url: 'http://127.0.0.1:4310', port: 4310, pid: 900 }, async () => null);
  assert.notEqual(verdict.status, 'foreign');
});
