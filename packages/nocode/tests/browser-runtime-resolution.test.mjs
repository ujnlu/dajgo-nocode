// judge 找不到自己包里带着的那份 playwright-core。
//
// 一份外部评审拆开 ZIP 后报告：`doctor` 说静态部分 10/10 ready，而交付前推荐跑的 `judge`
// 报 `Cannot find package 'playwright-core'`，手动指了包内路径才跑通。两半都是真的——包里
// 确实带着它（`vendor/dajgo-forge/assets/manus-web-dev/node_modules/playwright-core`），
// 而包的顶层没有 node_modules。Node 解析裸标识符只向上走、从不向下走，所以从 `scripts/`
// 发出的 `import('playwright-core')` 永远够不到它：解析顺序里只有「环境变量覆盖」和
// 「裸标识符」两项，缺的就是这条包内路径。
//
// 这条测试盯的是解析顺序本身，不是某台机器上的结果。
import assert from 'node:assert/strict';
import { createRequire } from 'node:module';
import path from 'node:path';
import test from 'node:test';
import { fileURLToPath } from 'node:url';
import { sharedAssetsRoot } from '../scripts/lib/assets.mjs';
import { loadChromium } from '../scripts/visual-judge.mjs';

const ROOT = path.dirname(path.dirname(fileURLToPath(import.meta.url)));
const requireFromJudge = createRequire(path.join(ROOT, 'scripts/visual-judge.mjs'));

// 这个装置带来的那份拷贝在哪儿，以及裸标识符能不能够到它。
function reachability() {
  let bare = null;
  try {
    bare = requireFromJudge.resolve('playwright-core');
  } catch { /* 够不到，正是下面要覆盖的那种装置 */ }
  return bare;
}

test('包内那份 playwright-core 在共享资源根下，而不是包的顶层', async () => {
  const vendored = path.join(await sharedAssetsRoot(), 'node_modules', 'playwright-core');
  requireFromJudge.resolve(vendored); // 解析不到会抛——这就是断言
});

test('裸标识符够不到时，loadChromium 仍然解析得出 chromium', async () => {
  assert.equal(process.env.DAJGO_PLAYWRIGHT_CORE, undefined,
    '这条测试要覆盖的是没有环境变量覆盖的那条路');
  const bare = reachability();
  const chromium = await loadChromium();
  assert.equal(typeof chromium.launch, 'function');
  if (bare === null) return; // 正是评审那台机器的形状：只有回退路能成
  // 这台机器上裸标识符本来就能解析，上面的断言因此不区分两条路。把回退路单独执行一遍，
  // 否则这条测试会在「回退被删掉」时照样通过。
  const fallback = requireFromJudge(
    path.join(await sharedAssetsRoot(), 'node_modules', 'playwright-core'));
  assert.equal(typeof (fallback?.chromium ?? fallback?.default?.chromium)?.launch, 'function');
});

test('解析顺序里既有环境变量覆盖，也有包内路径', async () => {
  const source = await import('node:fs/promises')
    .then(fs => fs.readFile(path.join(ROOT, 'scripts/visual-judge.mjs'), 'utf8'));
  const body = source.slice(source.indexOf('export async function loadChromium'),
    source.indexOf('async function executablePath'));
  assert.match(body, /DAJGO_PLAYWRIGHT_CORE/u, '环境变量覆盖必须还在，且在最前面');
  assert.match(body, /sharedAssetsRoot\(\)/u, '包内那份必须按路径解析，裸标识符到不了它');
  assert.ok(
    body.indexOf('DAJGO_PLAYWRIGHT_CORE') < body.indexOf('sharedAssetsRoot()'),
    '覆盖必须排在包内回退之前——否则指向共享安装的那条文档失效',
  );
});
