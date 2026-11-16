// 落地页的声明按钮文案：pack 写在 `sections[].actionLabels` 的按钮要画出来。
//
// 那个键早就投影进 `contract.ts`（`types.ts` 上写着「`actionLabels` is what a button should
// *say*」），而 `landing-plan.ts` 与 `toc-landing-view.tsx` 里一次都没出现过它 —— 一份写了
// 「QUERO PARTICIPAR DO FEIRÃO」的落地页，band 只剩标题，按钮文案在页面上一个字都没有，
// 底部那个通用 CTA 说的是别的话。实测一份汽车促销页：44 条逐字文案里 41 条在页，缺的 3 条
// 全是按钮。目的地仍由消费者角色的授权解析（`actionView`），所以这是文案不是行为。
import test from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';

const root = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..');
const read = file => readFileSync(path.join(root, file), 'utf8');

test('landing-plan 把 actionLabels 带进 DeclaredContent，并保留只有按钮的 band', () => {
  const source = read('template-fragment/structures/landing-plan.ts');
  assert.match(source, /readonly actionLabels\?: readonly string\[\];/u, 'DeclaredContent carries the labels');
  assert.match(source, /section\.actionLabels \?\? \[\]/u, 'the band copies them off the declared section');
  assert.match(source, /\|\| \(section\.actionLabels\?\.length \?\? 0\) > 0/u,
    'a band whose only content is its buttons is kept, not dropped');
  // The input type is a structural copy of `ViewContract['sections']`; a key read here
  // and missing there is a `tsc` failure in every generated app, not in this repo.
  const input = source.slice(source.indexOf('readonly sections?: readonly {'));
  assert.match(input.slice(0, 600), /readonly actionLabels\?: readonly string\[\];/u,
    'the plan input type mirrors the contract key it reads');
});

test('DeclaredBand 用 pack 的文案画按钮，目的地取已解析的 actionView；没有目的地就不画', () => {
  const source = read('template-fragment/structures/toc-landing-view.tsx');
  assert.match(source, /function DeclaredBand\(\s*\{ band, action \}: \{ band: DeclaredContent; action: \{ id: string \} \| null \},/u,
    'the band receives the resolved destination');
  assert.match(source, /\{action && \(band\.actionLabels\?\.length \?\? 0\) > 0 && \(/u,
    'no destination, no button — an inert call to action is refused');
  assert.match(source, /to=\{action\.id\}/u, 'the destination is the grant-resolved view, not a declared href');
  assert.match(source, /className=\{index === 0 \? CTA_PRIMARY : CTA_SECONDARY\}/u,
    'the first label is the primary button, the rest are secondary');
  assert.match(source, /<DeclaredBand key=\{band\.key\} band=\{band\} action=\{actionView\} \/>/u,
    'the call site passes it');
});

// Hero band 的 items 和按钮文案。
//
// `declaredContent` 把 hero band 过滤掉（它的标题**替换**页面自己的，这是对的），items 跟着
// 一起没了 —— 而语料里 130 个 hero band 的 items 就是那份要约本身（「✅ Veículos abaixo da
// tabela FIPE」「400+ veículos」）。实测那份汽车促销页：pack 写了 5 个 bullet 和 3 个徽章，
// 渲染出来的 hero 一条都没有。按钮同理：pack 写了「QUERO RECEBER AS OFERTAS」，页面画的是
// 目的地视图的标题。
test('heroCopy 带上 hero band 的 items 与 actionLabels', () => {
  const source = read('template-fragment/structures/landing-plan.ts');
  assert.match(source, /const heroItems = \(heroSection\?\.items \?\? \[\]\)/u, 'the hero band keeps its items');
  assert.match(source, /heroSection\.title \|\| heroSection\.subtitle \|\| heroItems\.length > 0/u,
    'a hero band with only items still counts as hero copy');
  assert.match(source, /readonly items\?: readonly \{\s*readonly title\?: string; readonly description\?: string; readonly badge\?: string;/u,
    'the plan type carries them');
});

test('hero 画出这些 items，主按钮优先用 pack 写的文案', () => {
  const source = read('template-fragment/structures/toc-landing-view.tsx');
  assert.match(source, /\(heroCopy\?\.items\?\.length \?\? 0\) > 0 && \(/u, 'the hero renders the declared items');
  assert.match(source, /heroCopy\?\.actionLabels\?\.\[0\] \?\? view\.landing\?\.ctaLabel \?\? ctaLabel\(actionView\)/u,
    'the pack label outranks the resolved view title, which stays as the fallback');
  assert.match(source, /heroCopy\?\.actionLabels\?\.\[1\] \?\? COPY\.browse/u, 'the secondary button too');
  // A bullet is a sentence; at 360px an unbreakable flex child widens the page.
  assert.match(source, /className="flex min-w-0 max-w-full flex-col break-words"/u,
    'hero items wrap instead of overflowing the narrow viewport');
});
