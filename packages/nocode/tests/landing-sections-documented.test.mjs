// 「编译得过、画得出来、文档里没有，于是没人写过」—— 这个仓库为这个形状翻过至少三次船
// （`filterFields`、`documents`/`reports`/`support`/`roleLandingViews` 四键、以及这一条）。
//
// `views[].sections` 是落地页自己的正文：契约里有（`ViewContract['sections']`）、投影里有
// （`open-shell.mjs` 逐条重建它）、渲染器里有（`landing-plan.ts` 的 `declaredContent` 与
// `toc-landing-view.tsx` 的整段区块渲染），而载荷文档从没提过它。后果写在渲染器自己的注释里：
// **164 个 ToC 落地页里 157 个零内容区块**。一份交付的托斯卡纳餐厅站因此被判
// 「无「关于我们」区块」0.00 与缺 CTA 区块 0.60，而两者都只差载荷里的一个键。
import assert from 'node:assert/strict';
import { readFile } from 'node:fs/promises';
import path from 'node:path';
import { fileURLToPath, pathToFileURL } from 'node:url';
import test from 'node:test';
import { forgeFile, templateFile } from './paths.mjs';

const HERE = path.dirname(fileURLToPath(import.meta.url));
// 载荷文档从技能自己的解析层拿：开发检出里在 `new-sKills/`，装好的包里在 `vendor/dajgo-forge/`。
const { payloadHelp } = await import(pathToFileURL(await forgeFile('scripts', 'payload-help.mjs')).href);

test('views 的形状里列出 sections', () => {
  const views = payloadHelp('derive').views;
  assert.match(views, /sections\?\s*\}\]/u, '形状那一行要带上它，否则读者不会往下读');
  assert.match(views, /`\[\{ id\?, type, title\?, subtitle\?, actionLabels\?: \[<copy>\], items\?: \[\{ title\?, description\?, badge\? \}\] \}\]`/u);
});

test('文档写清 hero 的特殊地位与 actionLabels 只是文案', () => {
  const views = payloadHelp('derive').views;
  assert.match(views, /type: "hero"/u);
  assert.match(views, /copy and never behaviour/u, '按钮的去向仍由角色授权决定');
});

test('三条链路仍然在：契约类型、投影、渲染器', async () => {
  const types = await readFile(await templateFile('client', 'src', 'business', 'types.ts'), 'utf8');
  assert.match(types, /readonly sections\?: readonly \{/u, '契约类型里有它');
  const shell = await readFile(await forgeFile('scripts', 'open-shell.mjs'), 'utf8');
  assert.match(shell, /sections: view\.sections/u, '投影把它带到客户端契约');
  const plan = await readFile(path.resolve(HERE, '../template-fragment/structures/landing-plan.ts'), 'utf8');
  assert.match(plan, /const declaredBands = input\.sections \?\? \[\];/u, '落地页计划读它');
});
