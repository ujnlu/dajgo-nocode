// 一张记录卡上的命令组把整页推横 —— 664px 的按钮装进 390px 的窗口。
//
// 复现来自 de-DE 的 123can.de Rezeptportal（round 42）：`PrescriptionDocument` 声明了一台
// 两条边的状态机加 create/update/delete，于是它的 files 面上每张卡都画五个命令
// 「Ansehen · Signatur übernehmen · Signatur ablehnen · Bearbeiten · Löschen」。
// `judge --url` 的原话：
//
//   disqualifying | dokumentenablage | mobile | overflow
//     page scrolls sideways: 693px of content in a 390px window
//     widest: div "AnsehenSignatur übernehmenSignatur ablehnenBearbeitenLöschen"
//
// 整份产物因此从 98（其余十八个面的均分）掉到 83。
//
// 病灶在 `record-cards.tsx` 那一组的 className 上，而且**两个窗口带的成因不一样**：
//
//   - `sm` 以下：承载这一行的卡片行是 `flex flex-wrap`，命令组已经能整组换到自己那一行，
//     它缺的是**在自己内部**折行的许可 —— 也就是 `flex-wrap`。
//   - `sm` 及以上：同一行是 `sm:flex-nowrap`，命令组必须和记录名共用一行，而组上写着
//     `shrink-0`：它把这个 flex item 钉死在 max-content 宽度上，卡片再窄也不让。
//     720px 视口实测 `documentElement.scrollWidth` = 747。
//
// 所以判据是两条，各守一个带，缺一条另一个带就还漏着。
//
// 量的是**规则本身**（这一组允不允许折、允不允许被压），不是某一次渲染的像素：钉像素要
// 起浏览器，钉某个产品的按钮文案会在下一次改文案时假绿。宽度那一段只用来说明「为什么一条
// 都不能少」：五个命令的墨宽下界已经越过 390 与 720 两条线。
import assert from 'node:assert/strict';
import { readFile } from 'node:fs/promises';
import path from 'node:path';
import test from 'node:test';
import { fileURLToPath } from 'node:url';

const ROOT = path.dirname(path.dirname(fileURLToPath(import.meta.url)));
const structure = name => readFile(path.join(ROOT, 'template-fragment/structures', name), 'utf8');

// 复现现场那五个命令，以及它们在 `text-sm` 下的保守墨宽下界。
const COMMANDS = ['Ansehen', 'Signatur übernehmen', 'Signatur ablehnen', 'Bearbeiten', 'Löschen'];
const LATIN_EM = 7.4;          // UI 字体在 14px 下的实测均宽，取偏小的一头
const BUTTON_CHROME = 2 + 24;  // 边框 + px-3
const ICON = 14 + 6;           // lucide 图标 + me-1.5
const GAP = 8;                 // INLINE_GAP 的下界 max(0.5rem, …)

function groupInkWidth(labels) {
  const buttons = labels.reduce((total, label) => total + label.length * LATIN_EM + BUTTON_CHROME + ICON, 0);
  return buttons + GAP * (labels.length - 1);
}

// 卡片行上那一组命令的 className。抓的是 `ms-auto` 那一段 —— 「这一组能不能让」就写在那里。
function actionGroupClasses(source) {
  const match = /className=\{cn\('ms-auto ([^']*)'/u.exec(source);
  assert.ok(match, 'record-cards.tsx 里必须仍有 `ms-auto` 那一组命令容器');
  return match[1];
}

test('五个命令的墨宽下界确实越过 390 与 720 两条线', () => {
  // 这一条是上面两条断言的前提：命令组的宽度由**声明了多少个动词**决定，不由视口决定。
  // 它越过哪条线，哪条线上就必须有一个「让」的出口。
  const width = groupInkWidth(COMMANDS);
  assert.ok(width > 390, `五个命令按下界算 ${Math.round(width)}px，本来就该越过 390`);
  assert.ok(width > 720 - 120, `五个命令按下界算 ${Math.round(width)}px，在 720 的卡片里也放不下记录名`);
});

test('记录卡的命令组可以在自己内部折行（sm 以下的带）', async () => {
  const classes = actionGroupClasses(await structure('record-cards.tsx'));
  assert.match(
    classes, /\bflex-wrap\b/u,
    '命令组没有 flex-wrap：sm 以下卡片行虽然把它整组换了行，它自己仍是一条不折的按钮带，'
    + '多出来的宽度直接推横整页（实测 693px 内容 / 390px 视口）',
  );
});

test('记录卡的命令组可以被卡片压窄（sm 及以上的带）', async () => {
  const classes = actionGroupClasses(await structure('record-cards.tsx'));
  assert.doesNotMatch(
    classes, /\bshrink-0\b/u,
    '命令组写着 shrink-0：sm 及以上那一行是 sm:flex-nowrap，组必须和记录名共用一行，'
    + '而 shrink-0 把它钉在 max-content 上，卡片再窄也不让（实测 720 视口 scrollWidth 747）。'
    + 'max-w-full 在这里救不了它 —— 上界算的是父级宽度，而父级此刻自己就已经被撑破了',
  );
  assert.match(
    classes, /\bmin-w-0\b/u,
    '收缩得动还要 min-w-0：flex item 的自动最小宽度是 min-content，不写这一条压不到折行点',
  );
});
