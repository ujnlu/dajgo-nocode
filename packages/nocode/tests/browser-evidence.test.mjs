// 浏览器证据的两个前提：仪器真的开过，观测真的是这一趟写的。
//
// 两条都不是产品判断，都是关于"这次检查有没有发生"的判断，而这正是本仓库反复付过代价
// 的一类洞：worktree 缺 node_modules 时浏览器 QA 静默返回空、Chromium 被 OOM 杀掉被读成
// 产品缺陷、`--force-browser` 在观测自称 failed 时返回 `{"status":"ok","results":[]}`。
// 所以这里测的是两个判定函数**被真的执行**，而不是源码里出现过某段正则。
import assert from 'node:assert/strict';
import { mkdtemp, readFile, writeFile } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import path from 'node:path';
import test from 'node:test';
import { fileURLToPath } from 'node:url';
import { PREFLIGHT_CODES, browserInstrument, staleObservation } from '../scripts/verify.mjs';
import { scratchDir } from './paths.mjs';

const ROOT = path.dirname(path.dirname(fileURLToPath(import.meta.url)));

test('forge 自己的两个不可用码原样传出来，而不是压成一个 blocked', async () => {
  // `browserRuntimePreflight` 抛的就是这两个码：驱动导入不了 / 找不到 Chromium 可执行文件。
  // 它们说的是这台机器，不是这个产品——两者合并之后，调用方就再也分不清该修哪一个。
  const driver = await browserInstrument({
    preflight: () => Promise.reject(new Error('PLAYWRIGHT_COLLECTOR_UNAVAILABLE: Cannot find package')),
  });
  assert.equal(driver.status, 'unavailable');
  assert.equal(driver.code, 'PLAYWRIGHT_COLLECTOR_UNAVAILABLE');

  const chromium = await browserInstrument({
    preflight: () => Promise.reject(new Error('BROWSER_RUNTIME_UNAVAILABLE: no system or Playwright Chromium executable was found')),
  });
  assert.equal(chromium.status, 'unavailable');
  assert.equal(chromium.code, 'BROWSER_RUNTIME_UNAVAILABLE');
});

test('前置检查本身塌掉时也算仪器不可用，不算产品通过', async () => {
  // vendored 的 browser-runtime.mjs 读不到、import 失败——没有码可抄，但结论一样：
  // 浏览器没开过。这一趟绝不能因为"没拿到产品发现"而变成绿的。
  const broken = await browserInstrument({
    preflight: () => Promise.reject(new Error('ENOENT: no such file or directory')),
  });
  assert.equal(broken.status, 'unavailable');
  assert.equal(broken.code, 'BROWSER_PREFLIGHT_FAILED');
  assert.match(broken.detail, /ENOENT/u);
});

test('仪器就绪时不拦路', async () => {
  assert.deepEqual(await browserInstrument({ preflight: () => Promise.resolve({ status: 'ready' }) }), { status: 'ready' });
});

test('观测没动过就是没写过：重放不能算一次新的通过', () => {
  // 实测过的那次：重跑十秒返回一模一样的耗时，浏览器根本没开，却被读成第二次干净结果。
  const before = { mtimeMs: 1_000, size: 42 };
  assert.equal(staleObservation(before, { mtimeMs: 1_000, size: 42 }), true, '同一个 mtime 不是新证据');
  assert.equal(staleObservation(before, { mtimeMs: 999, size: 42 }), true, '更旧的更不是');
  assert.equal(staleObservation(before, { mtimeMs: 1_001, size: 42 }), false, '写过了就是新的');
  // 之前没有观测文件，不叫"陈旧"——这一趟是第一次，别把首跑判成重放。
  assert.equal(staleObservation(null, { mtimeMs: 1_001, size: 42 }), false);
});

test('两个判定都接在浏览器分支里，而不是导出了却没人调用', async () => {
  // 只导出、只单测，是本仓库出过的另一种失败：函数正确、调用点不存在。
  // 所以断言的是它们出现在 `withBrowserPass` 这个函数体内，不是文件里任意位置。
  const source = await readFile(path.join(ROOT, 'scripts/verify.mjs'), 'utf8');
  const start = source.indexOf('async function withBrowserPass');
  assert.ok(start > 0, 'withBrowserPass 还在');
  const body = source.slice(start, source.indexOf('\nconst OBSERVATION_PATH', start));
  assert.match(body, /await browserInstrument\(\)/u, '仪器检查要在开浏览器之前调用');
  assert.match(body, /staleObservation\(observedBefore, observedAfter\)/u, '新鲜度判定要真的被调用');
  // 顺序也是判定的一部分：先问仪器，再花那几分钟。
  assert.ok(
    body.indexOf('browserInstrument') < body.indexOf('runForge'),
    '仪器检查必须早于 forge 那一趟，否则省不下任何时间',
  );
});

test('已知码集合不能和 forge 真正抛的码漂移', async () => {
  // 这个集合是手写的，手写的东西会过期。所以直接读 forge 那个前置检查的源码，
  // 把它 `throw new Error('CODE: ...')` 的码全抽出来对一遍。多一个、改一个名字，
  // 这里就红——而不是等到某台机器上真的缺浏览器时，才发现码认不出来。
  const { assetPaths } = await import('../scripts/lib/assets.mjs');
  const { scripts } = await assetPaths();
  const source = await readFile(path.join(scripts, 'browser-runtime.mjs'), 'utf8');
  const body = source.slice(source.indexOf('export async function browserRuntimePreflight'));
  const thrown = [...body.matchAll(/new Error\(\s*[`'"]([A-Z][A-Z_]+):/gu)].map(match => match[1]);
  assert.ok(thrown.length >= 2, `前置检查应当抛出带码的错误，实际抽到 ${thrown.length} 个`);
  for (const code of new Set(thrown)) {
    assert.ok(PREFLIGHT_CODES.has(code), `forge 抛了 ${code}，但 nocode 的已知码集合里没有它`);
  }
});

test('临时目录里的真实文件也走同一条判定', async () => {
  // stat 的行为不用猜。写一次、读一次戳，再写一次、再读一次戳。
  const dir = await scratchDir('nocode-observation-');
  const file = path.join(dir, 'browser-observation.json');
  const { stat } = await import('node:fs/promises');
  await writeFile(file, '{"status":"passed"}');
  const first = await stat(file).then(info => ({ mtimeMs: info.mtimeMs, size: info.size }));
  assert.equal(staleObservation(first, first), true, '同一次 stat 当然不是新证据');
  await new Promise(resolve => setTimeout(resolve, 12));
  await writeFile(file, '{"status":"failed"}');
  const second = await stat(file).then(info => ({ mtimeMs: info.mtimeMs, size: info.size }));
  assert.equal(staleObservation(first, second), false, '真写过一次就不该判成陈旧');
});
