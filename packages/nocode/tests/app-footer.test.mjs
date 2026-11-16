// 页面底部那一条，和它的三条规则。
//
// 两份交付因为它的缺席被扣分（餐厅站「无页脚（无营业时间/社交/隐私链接分区）」、韩国租赁站
// 「푸터 회사 정보 미구현」），而渲染器里根本没有这个结构 —— 缺的不是样式，是一个把营业时间、
// 地址、社交与隐私链接说出来的地方。这一组钉的是它作为**能力**的三条判据，不是它的类名：
// 没声明就不画、链接必须是外部地址、位置在表面之后。
import assert from 'node:assert/strict';
import { readFile } from 'node:fs/promises';
import path from 'node:path';
import { fileURLToPath, pathToFileURL } from 'node:url';
import test from 'node:test';
import { forgeFile } from './paths.mjs';

const HERE = path.dirname(fileURLToPath(import.meta.url));
const read = rel => readFile(path.resolve(HERE, '..', rel), 'utf8');

test('没有声明 footer 的产品不画页脚 —— 后台控制台不该凭空长出一条', async () => {
  const source = await read('template-fragment/structures/app-support.tsx');
  assert.match(source, /const footer = CONTRACT\.support\?\.footer;\s*\n\s*if \(!footer\) return null;/u,
    '缺席是默认值，而不是一个空壳');
  // 声明了但每一格都是空的，也不画：一条只有边框的灰带子比没有更糟。
  assert.match(source, /if \(facts\.length === 0 && links\.length === 0 && !footer\.about && !footer\.legal\) return null;/u);
});

test('页脚链接必须是外部地址，其余静默丢弃而不是画成死链', async () => {
  const source = await read('template-fragment/structures/app-support.tsx');
  assert.match(source, /\(footer\.links \?\? \[\]\)\.filter\(link => externalHrefOf\(link\.url\)\)/u);
  assert.match(source, /target="_blank" rel="noreferrer"/u, '外部链接开新标签页');
});

test('页脚画在表面之后，通告横幅画在表面之前', async () => {
  const source = await read('template-fragment/view-renderer/ViewRenderer.tsx');
  const support = source.indexOf('<AppSupport />');
  const surface = source.indexOf('surfaceFor(kind, view, landing, loading, permissions)');
  const footer = source.indexOf('<AppFooter />');
  assert.ok(support > 0 && surface > 0 && footer > 0, '三者都要在同一棵子树里');
  assert.ok(support < surface, '通告是读这一页之前要知道的事');
  assert.ok(footer > surface, '页脚是读完这一页之后才看的东西');
});

test('四个事实的标签走共享文案表，十二种语言各一份', async () => {
  const copy = await read('template-fragment/structures/copy.ts');
  assert.match(copy, /export const FOOTER_COPY = \{/u);
  for (const key of ['hours', 'address', 'phone', 'email']) {
    const line = copy.split('\n').find(row => row.trim().startsWith(`${key}: pick(`));
    assert.ok(line, `${key} 要有一行 pick()`);
    for (const lang of ['ko', 'ar', 'zh', 'pt', 'tr']) {
      assert.match(line, new RegExp(`\\b${lang}: '[^']+'`, 'u'),
        `${key} 缺 ${lang}，页脚会在那些产品上说英语`);
    }
  }
  const source = await read('template-fragment/structures/app-support.tsx');
  assert.doesNotMatch(source, /label: '[A-Za-z]/u, '标签不能写死成英文字面量');
});

test('payload-help 把 footer 写进 support 的形状里', async () => {
  const { payloadHelp } = await import(pathToFileURL(await forgeFile('scripts', 'payload-help.mjs')).href);
  const help = payloadHelp('derive');
  const support = JSON.stringify(help.support ?? '');
  assert.match(support, /footer\?: \{ about\?, hours\?, address\?, phone\?, email\?, links\?: \[\{ label, url \}\], legal\? \}/u);
  assert.match(support, /无页脚/u, '为什么要写它，理由留在文档里');
});
