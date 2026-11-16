import assert from 'node:assert/strict';
import test from 'node:test';
import { readFileSync } from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { sharedFile } from './paths.mjs';

const HERE = path.dirname(fileURLToPath(import.meta.url));
const landing = readFileSync(path.resolve(HERE, '../template-fragment/structures/toc-landing-view.tsx'), 'utf8');
const renderApp = readFileSync(path.resolve(HERE, '../scripts/render-app.mjs'), 'utf8');

// 一份请求点名八道特色菜、`landing.collections` 声明 `limit: 8`,首页画了六张:区块的上限
// 曾是写死的 `slice(0, 6)`。声明的上限现在算数,十二是天花板。
test('a landing collection\'s declared limit decides how many cards its section draws', () => {
  assert.match(landing, /records\.slice\(0, collection\?\.limit \? Math\.min\(Math\.max\(1, collection\.limit\), 12\) : 6\)/u);
});

// 一家意大利餐馆的契约读作 Piatto / Recensione / Sede,照片库的标签一个都对不上,hero 就没有
// 照片;而请求原文写着 餐厅 / 托斯卡纳。hero 照片的匹配词现在带上 `forge/user-prompt.md`。
test('the landing hero photograph is matched on the request text as well as the contract', () => {
  assert.match(renderApp, /async function readPageHeroPhoto\(contract, appRoot = null\)/u);
  assert.match(renderApp, /path\.resolve\(appRoot, '\.\.', 'forge', 'user-prompt\.md'\)/u);
  assert.match(renderApp, /prompt\.slice\(0, 4000\)/u);
  assert.match(renderApp, /readPageHeroPhoto\(contract, appRoot\)/u);
});

// 地图库的署名链接(OpenFreeMap · © OpenMapTiles · OpenStreetMap)是库自己 14px 画的版权文字,
// 不是产品的控件;一张干净的联系页因此被记了三处「触控目标小于 44px」。
test('map attribution credits are chrome, not tap targets', () => {
  const probe = readFileSync(path.resolve(HERE, '../scripts/lib/visual-probe.mjs'), 'utf8');
  assert.match(probe, /closest\('nav, \[data-view-target\], aside, \.maplibregl-ctrl-attrib, \.leaflet-control-attribution'\)/u);
  assert.match(probe, /const text = element\.closest\('\.maplibregl-ctrl-attrib, \.leaflet-control-attribution'\) \? '' : directText\(element\);/u);
});

// 「全站右下角固定显示 WhatsApp 浮动按钮」:浮动按钮原来只能指向一个 View。`support.feedback.url`
// 是另一半 —— 外部地址,新标签页打开,带主机对应的标志。
test('the floating support button can open an external address', () => {
  const support = readFileSync(path.resolve(HERE, '../template-fragment/structures/app-support.tsx'), 'utf8');
  assert.match(support, /const feedbackUrl = externalHrefOf\(support\.feedback\?\.url\);/u);
  assert.match(support, /data-floating-contact=""/u);
  const fields = readFileSync(path.resolve(HERE, '../template-fragment/structures/field-render.tsx'), 'utf8');
  assert.match(fields, /wa\\\.me\|whatsapp\\\.com/u);
});

// `typography` 写着 Nunito 而页面是系统无衬线:名单里只有 Nunito Sans。名单是可加载的承诺,
// 请求点名最多的那批普通 Google 族要在里面。
// 共享资源根走 `paths.mjs` —— `../../../assets/…` 只在开发检出里成立,装进包以后这条路
// 指到包外,`package-completeness` 正是为此把它判红。
test('the Google Fonts allowlist carries the families requests name most', async () => {
  const theme = readFileSync(await sharedFile('scripts/compile-theme.mjs'), 'utf8');
  for (const family of ['Nunito', 'Poppins', 'Montserrat', 'Lato', 'Playfair Display', 'Inter']) assert.ok(theme.includes(`"${family}"`), family);
});

// 地图页原本只有标题与计数行两档字号,judge 的 hierarchy 判据在手机视口把每个带地图的产品都
// 记一条 minor。一句正文既补了那一档,也告诉第一次打开地图的人点位可以点开。
test('the map view carries a body line between its title and its counts', () => {
  const source = readFileSync(path.resolve(HERE, '../template-fragment/structures/geographic-map-view.tsx'), 'utf8');
  assert.match(source, /className="text-base text-muted-foreground"/u);
  assert.match(source, /Select a record on the map to open its detail/u);
});
