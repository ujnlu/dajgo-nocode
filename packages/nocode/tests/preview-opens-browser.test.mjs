// `preview` 自己把地址开进浏览器，不等谁去点。
//
// 打开这一步永远不能让 preview 失败：服务器已经起来、地址已经核实，打不开只是少一次跳转。
// 所以断言的是三件事：平台各有各的启动器；没有显示器时说清原因而不是报错；启动器起不来
// 也只是 `opened: false`。
import assert from 'node:assert/strict';
import test from 'node:test';
import { EventEmitter } from 'node:events';

import { hasDisplay, launcherFor, openInBrowser } from '../scripts/lib/open-browser.mjs';

const URL = 'http://127.0.0.1:4310';

function fakeSpawn(record, { exitCode = 0, fail = null } = {}) {
  return (file, args, options) => {
    record.push({ file, args, options });
    const child = new EventEmitter();
    child.unref = () => {};
    setImmediate(() => {
      if (fail) child.emit('error', new Error(fail));
      else child.emit('exit', exitCode);
    });
    return child;
  };
}

test('each desktop platform gets its own default-handler launcher', () => {
  assert.deepEqual(launcherFor(URL, 'darwin'), { file: 'open', args: [URL] });
  assert.deepEqual(launcherFor(URL, 'win32'), { file: 'cmd', args: ['/c', 'start', '', URL] });
  assert.deepEqual(launcherFor(URL, 'linux'), { file: 'xdg-open', args: [URL] });
});

test('a Linux box with no graphical session is reported, not attempted', async () => {
  assert.equal(hasDisplay('linux', {}), false);
  assert.equal(hasDisplay('linux', { DISPLAY: ':0' }), true);
  assert.equal(hasDisplay('darwin', {}), true);
  const spawned = [];
  const result = await openInBrowser(URL, { platform: 'linux', env: {}, spawn: fakeSpawn(spawned) });
  assert.equal(result.opened, false);
  assert.match(result.reason, /no graphical session/u);
  assert.deepEqual(spawned, []);
});

test('the launcher is spawned detached with the URL and reports opened', async () => {
  const spawned = [];
  const env = { DISPLAY: ':0' };
  const result = await openInBrowser(URL, { platform: 'linux', env, spawn: fakeSpawn(spawned) });
  assert.deepEqual(result, { opened: true, via: 'xdg-open' });
  assert.equal(spawned.length, 1);
  assert.deepEqual(spawned[0].args, [URL]);
  assert.equal(spawned[0].options.detached, true);
  assert.equal(spawned[0].options.stdio, 'ignore');
});

test('a launcher that cannot start or exits nonzero is opened: false with the reason', async () => {
  const env = { DISPLAY: ':0' };
  const missing = await openInBrowser(URL, { platform: 'linux', env, spawn: fakeSpawn([], { fail: 'ENOENT' }) });
  assert.equal(missing.opened, false);
  assert.match(missing.reason, /xdg-open failed to start: ENOENT/u);
  const refused = await openInBrowser(URL, { platform: 'darwin', env, spawn: fakeSpawn([], { exitCode: 1 }) });
  assert.deepEqual(refused, { opened: false, reason: 'open exited 1' });
});

test('NOCODE_NO_OPEN=1 and a non-http URL are both declined without spawning', async () => {
  const spawned = [];
  const off = await openInBrowser(URL, { platform: 'darwin', env: { NOCODE_NO_OPEN: '1' }, spawn: fakeSpawn(spawned) });
  assert.equal(off.opened, false);
  assert.match(off.reason, /NOCODE_NO_OPEN/u);
  const bad = await openInBrowser('file:///etc/passwd', { platform: 'darwin', env: {}, spawn: fakeSpawn(spawned) });
  assert.equal(bad.opened, false);
  assert.deepEqual(spawned, []);
});
