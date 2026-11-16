// `derive` 没有载荷来源时要立刻拒绝,不能坐在 stdin 上等。
//
// 实测:`nocode derive <root> --payload payload.json` —— 一个凭记忆敲出来的标志 —— 被原样
// 转给 forge,forge 等 stdin 等了十一分钟,两条流上都没有一个字说为什么。一次命令合计不到
// 两分钟的运行为此丢了一半预算。现在 `--payload <file>` 是 `--stdin` 的文件版,两者都没有
// 就拒绝并说出正确的写法。
import assert from 'node:assert/strict';
import { spawn } from 'node:child_process';
import { mkdir, writeFile } from 'node:fs/promises';
import path from 'node:path';
import test from 'node:test';
import { fileURLToPath } from 'node:url';
import { scratchDir } from './paths.mjs';

const NOCODE = fileURLToPath(new URL('../nocode.mjs', import.meta.url));

function run(args, { stdin = 'ignore', timeoutMs = 20000 } = {}) {
  return new Promise(resolve => {
    const child = spawn(process.execPath, [NOCODE, ...args], { stdio: [stdin, 'pipe', 'pipe'] });
    let out = ''; let err = '';
    child.stdout.on('data', chunk => { out += chunk; });
    child.stderr.on('data', chunk => { err += chunk; });
    const timer = setTimeout(() => { child.kill('SIGKILL'); resolve({ code: 'timeout', out, err }); }, timeoutMs);
    child.on('close', code => { clearTimeout(timer); resolve({ code, out, err }); });
  });
}

test('derive with neither --stdin nor --payload refuses at once and names both spellings', async () => {
  const root = path.join(await scratchDir('derive-refuse'), 'app');
  await mkdir(path.join(root, 'forge'), { recursive: true });
  const started = Date.now();
  const result = await run(['derive', root]);
  assert.notEqual(result.code, 'timeout', 'derive sat waiting instead of refusing');
  assert.equal(result.code, 1);
  assert.match(result.out, /NOCODE_DERIVE_NEEDS_PAYLOAD/u);
  assert.match(result.out, /--stdin < payload\.json/u);
  assert.ok(Date.now() - started < 15000, 'refusal must not wait on anything');
});

test('--payload <file> is read as the payload rather than forwarded as an unknown flag', async () => {
  const root = path.join(await scratchDir('derive-payload-flag'), 'app');
  await mkdir(path.join(root, 'forge'), { recursive: true });
  const payload = path.join(root, 'payload.json');
  await writeFile(payload, JSON.stringify({ name: 'x', entities: [] }));
  const result = await run(['derive', root, '--payload', payload]);
  assert.notEqual(result.code, 'timeout', 'derive hung on stdin with --payload given');
  assert.doesNotMatch(result.out, /NOCODE_DERIVE_NEEDS_PAYLOAD/u);
});
