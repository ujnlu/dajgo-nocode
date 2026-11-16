import assert from 'node:assert/strict';
import test from 'node:test';
import { spawn } from 'node:child_process';
import { readFileSync, existsSync } from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { stripTypeScriptTypes } from 'node:module';
import { repoFile } from './paths.mjs';

// Resolve the checkout from either test location or invocation directory, so the
// same test also runs while its review candidate lives outside the tests folder.
const templates = [
  'assets/manus-web-dev/templates/web-db-user/server/_core/index.ts',
  'new-sKills/templates/web-db-user/server/_core/index.ts',
];
// 两份运行时模板的真实位置。
//
// 这里原先是一次向上搜索：找一个同时含有上面两条**仓库相对**路径的目录。在开发检出里那就是
// 仓库根；在装好的技能里两者分别落在 `vendor/dajgo-forge/` 的两棵子树下，没有任何一个共同
// 祖先同时含有这两条路径，于是搜索走到文件系统根、抛「Both real runtime templates must
// exist」——一条读起来像「模板不见了」的错，而模板一个不少。`repoFile` 按前缀解析，两种形状
// 都认；断言留着，它本来问的就是「两份模板都在」。
const resolvedPaths = new Map(await Promise.all(
  templates.map(async file => [file, await repoFile(file)])));
const resolved = file => resolvedPaths.get(file) ?? file;
// 装好的技能只带 forge 那一份。`assets/manus-web-dev/templates/` 是开发检出里的第二份副本，
// 运行时不读它（`scripts/` 里对它零引用），打包也没有理由带上它 —— 所以「两份都在」是**检出**
// 的不变量，不是包的。这里按在场的那些跑，一份都没有才是真的坏了：那种沉默才是这个仓库
// 反复付过代价的假绿。
const presentTemplates = templates.filter(file => existsSync(resolved(file)));
assert.ok(presentTemplates.length > 0,
  `No runtime template resolved; looked for ${templates.join(', ')}`);
function runtimeHandler(file) {
  const source = readFileSync(resolved(file), 'utf8');
  const start = source.lastIndexOf('if (process.env.NODE_ENV === "development") {');
  const end = source.indexOf('\n\nstartServer()', start);
  assert.ok(start >= 0 && end > start, `Cannot locate runtime handlers in ${file}`);
  return stripTypeScriptTypes(source.slice(start, end));
}

async function run(handler, mode, environment) {
  const childSource = `
    const fs = require('node:fs');
    let errors = 0;
    process.on('uncaughtExceptionMonitor', error => {
      errors++;
      if (errors <= 3 || errors === 1000)
        fs.writeSync(3, JSON.stringify({ code: error.code, message: error.message, errors }) + '\\n');
      if (errors >= 1000) process.exit(77);
    });
    ${handler}
    fs.writeSync(1, 'READY\\n');
    process.stdin.once('data', () => {
      setTimeout(() => { fs.writeSync(3, JSON.stringify({ completed: true, errors }) + '\\n'); process.exit(0); }, 250);
      const mode = ${JSON.stringify(mode)};
      if (mode === 'stdout' || mode === 'stderr') process[mode].write('stream write\\n');
      else if (mode === 'rejection') Promise.reject(new Error('business rejection retained'));
      else if (mode === 'stream-other') {
        const error = new Error('other stream error retained'); error.code = 'ENOSPC';
        process.stdout.emit('error', error);
      } else {
        const error = new Error('business exception retained');
        if (mode === 'business-epipe') error.code = 'EPIPE';
        throw error;
      }
    });
  `;
  const child = spawn(process.execPath, ['-e', childSource], {
    env: { ...process.env, NODE_ENV: environment }, stdio: ['pipe', 'pipe', 'pipe', 'pipe'],
  });
  let stderr = '', trace = '', ready = '', started = false;
  child.stderr.on('data', chunk => { stderr += chunk; });
  child.stdio[3].on('data', chunk => { trace += chunk; });
  // The safety channel is independent of the deliberately destroyed log pipe.
  child.stdin.on('error', () => {});
  return await new Promise((resolve, reject) => {
    const timeout = setTimeout(() => { child.kill('SIGKILL'); }, 2500);
    child.stdout.on('data', chunk => {
      ready += chunk;
      if (started || !ready.includes('READY\n')) return;
      started = true;
      if (mode === 'stdout' || mode === 'stderr') child[mode].destroy();
      child.stdin.end('go\n');
    });
    child.once('error', error => { clearTimeout(timeout); child.kill('SIGKILL'); reject(error); });
    child.once('close', (code, signal) => {
      clearTimeout(timeout);
      resolve({ code, signal, started, stderr, events: trace.trim() ? trace.trim().split('\n').map(JSON.parse) : [] });
    });
  });
}

const cases = [
  ['stderr', 'development'], ['stdout', 'development'],
  ['ordinary', 'development'], ['business-epipe', 'development'],
  ['rejection', 'development'], ['stream-other', 'development'],
  ['ordinary', 'production'], ['stdout', 'production'],
];
for (const file of presentTemplates) {
  for (const [mode, environment] of cases) {
    test(`${file}: ${environment} ${mode}`, { timeout: 4000 }, async () => {
      const result = await run(runtimeHandler(file), mode, environment);
      assert.equal(result.started, true);
      assert.equal(result.signal, null, 'child timed out or was killed');
      const pipe = mode === 'stdout' || mode === 'stderr';
      assert.equal(result.code, pipe || environment === 'production' ? 1 : 0,
        `must neither loop nor silently retain a broken output: ${JSON.stringify(result.events)}`);
      if (!pipe && environment === 'development') {
        assert.match(result.stderr, /retained/);
        assert.ok(result.events.some(event => event.completed));
        if (mode === 'business-epipe') assert.ok(result.events.some(event => event.code === 'EPIPE'));
        if (mode === 'stream-other') assert.ok(result.events.some(event => event.code === 'ENOSPC'));
      }
      if (pipe && environment === 'development') assert.equal(result.events.length, 0, 'stream EPIPE must not recurse through uncaughtException');
    });
  }
}
