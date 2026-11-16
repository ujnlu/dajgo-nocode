// The first screen of a contract View, measured in a real browser.
//
// The fixtures reconstruct the delivered pair this exists for: a resource library whose
// comp draws search + categories + resource cards under a 20%-tall hero band, delivered
// as a page whose entire first viewport is the hero — title, subtitle, four badges, two
// navigation buttons, a line-art illustration — with the catalogue below the fold. The
// house style carried perfectly, which is why it read as designed while showing nothing,
// and every gate passed.

import assert from 'node:assert/strict';
import { existsSync } from 'node:fs';
import path from 'node:path';
import test from 'node:test';
import { fileURLToPath } from 'node:url';

import {
  FOLD_PROSE_FLOOR,
  foldAudit,
  foldFailure,
} from '../../shared/scripts/browser-qa-collector.mjs';

const here = path.dirname(fileURLToPath(import.meta.url));

async function chromiumOrNull() {
  const modulePath = path.join(here, '../../shared/node_modules/playwright-core');
  if (!existsSync(modulePath)) return null;
  const loaded = await import(`${modulePath}/index.js`);
  const chromium = loaded.chromium ?? loaded.default?.chromium;
  if (!chromium || !existsSync(chromium.executablePath())) return null;
  return chromium;
}

// The delivered fold: everything is about the product, nothing is the product. The
// catalogue exists — below the viewport, behind the button.
const HERO_PAGE = `<!doctype html><meta charset="utf-8"><body style="margin:0;font:16px system-ui">
<div data-view-id="resource-home" style="min-height:100vh;padding:48px">
  <div style="color:#c2410c">免费资源社区</div>
  <h1 style="font-size:56px;margin:12px 0">五城资源库</h1>
  <p style="max-width:640px">一个由社区共建、经过审核的联机模组资源库。发现可靠脚本与高质量车辆。</p>
  <div>社区共建 · 永久免费 · 安全审核 · 持续维护</div>
  <a href="/catalogue" role="button">浏览资源目录</a> <a href="/submit" role="button">分享你的资源</a>
  <svg width="900" height="420"><path d="M0 400 C 300 100 600 380 900 200" stroke="#c2410c" fill="none"/></svg>
</div>
<div style="padding:48px">
  <input aria-label="搜索资源" placeholder="搜索资源">
  ${Array.from({ length: 8 }, (unused, index) => `<div data-record-id="r${index}" style="height:120px;border:1px solid #ddd;margin:12px 0"><span data-field-value="title">简易商店系统 ${index}</span></div>`).join('')}
</div>`;

// The comp's own composition: the same hero as a band, the work in the fold beside it.
const CATALOGUE_PAGE = HERO_PAGE
  .replace('min-height:100vh', 'min-height:180px')
  .replace('font-size:56px', 'font-size:32px')
  .replace('width="900" height="420"', 'width="300" height="80"');

test('a full-viewport hero over an off-screen catalogue is named, the comp\'s band is not', async () => {
  const chromium = await chromiumOrNull();
  if (!chromium) return;
  const browser = await chromium.launch();
  try {
    const page = await browser.newPage({ viewport: { width: 1280, height: 720 } });
    await page.setContent(HERO_PAGE);
    const hero = await foldAudit(page);
    assert.equal(hero.hasWork, false, 'nothing actionable in the delivered fold');
    assert.ok(hero.proseCharacters < FOLD_PROSE_FLOOR,
      `the announcements are not reading: ${hero.proseCharacters}`);
    const failure = foldFailure({ viewId: 'resource-home', ...hero });
    assert.match(failure, /^resource-home first screen carries no business surface/u);
    assert.match(failure, /full-viewport hero/u);

    await page.setContent(CATALOGUE_PAGE);
    const band = await foldAudit(page);
    assert.equal(band.hasWork, true, 'the hero as a band leaves the work in the fold');
    assert.equal(foldFailure({ viewId: 'resource-home', ...band }), null);
  } finally {
    await browser.close();
  }
});

test('the folds this deliberately leaves alone', async () => {
  const chromium = await chromiumOrNull();
  if (!chromium) return;
  const browser = await chromium.launch();
  try {
    const page = await browser.newPage({ viewport: { width: 1280, height: 720 } });
    // A login page: two inputs are work, however sparse the frame.
    await page.setContent('<!doctype html><body style="margin:0"><div style="height:100vh;display:grid;place-items:center"><form><h1>管理员登录</h1><input name="user"><input type="password" name="pass"><button type="submit">登录</button></form></div>');
    assert.equal((await foldAudit(page)).hasWork, true);
    // A help page: no markers, no controls — a body of reading is what it leads with.
    await page.setContent(`<!doctype html><body style="margin:0;font:16px/1.7 system-ui"><article style="max-width:680px;padding:40px"><h1>使用指南</h1>${'<p>提交资源前请确认压缩包内包含 fxmanifest 与说明文件，审核通常在四十八小时内完成，通过后会在资源页展示作者署名与版本历史。</p>'.repeat(4)}</article>`);
    const help = await foldAudit(page);
    assert.equal(help.hasWork, false);
    assert.ok(help.proseCharacters >= FOLD_PROSE_FLOOR, `reading counts: ${help.proseCharacters}`);
    assert.equal(foldFailure({ viewId: 'help-centre', ...help }), null);
    // An empty state is work: the product answering "nothing here yet" is showing itself.
    await page.setContent('<!doctype html><body style="margin:0"><div style="height:100vh"><h1>我的收藏</h1><div data-empty-state="true">还没有收藏任何资源</div></div>');
    assert.equal(foldFailure({ viewId: 'favourites', ...await foldAudit(page) }), null);
  } finally {
    await browser.close();
  }
});

test('the judgement, offline', () => {
  assert.equal(foldFailure({ viewId: 'v', hasWork: true, proseCharacters: 0 }), null);
  assert.equal(foldFailure({ viewId: 'v', hasWork: false, proseCharacters: FOLD_PROSE_FLOOR }), null);
  assert.match(foldFailure({ viewId: 'v', hasWork: false, proseCharacters: 90 }), /90 character/u);
});
