// 一条记录要能变成一张纸。
//
// 「必须…实现真实、可校验的单页 PDF 收据」—— 一份交付的验收 blocker,证据是
// 「REC-0001 的 P1.pdf href 为 data:text/plain,base64 解码仅为 Pioneer A4 receipt
// REC-0001;不是 PDF,也没有患者、测试、付款和余额内容」。这套东西当时一个打印能力都没有,
// 于是那个位置被一个假附件填上了 —— 而一个自称 PDF、内容是一行纯文本的附件,比没有更坏。
//
// 走浏览器自己的打印:纸上的值就是页面上已经渲染好的那些真实值,没有第二次取数、没有第二套
// 排版 —— 「可校验」正是这个意思。这个文件钉的是那几个一错就静默失效的细节。
import assert from 'node:assert/strict';
import test from 'node:test';
import { readFile } from 'node:fs/promises';
import { fileURLToPath } from 'node:url';
import { templateFile } from './paths.mjs';

const css = await readFile(await templateFile('client', 'src', 'index.css'), 'utf8');
const print = css.match(/@media print \{[\s\S]*?\n\}\n/u)?.[0] ?? '';
const dialog = await readFile(
  fileURLToPath(new URL('../template-fragment/structures/record-detail-dialog.tsx', import.meta.url)),
  'utf8',
);
const detail = await readFile(
  fileURLToPath(new URL('../template-fragment/structures/entity-detail-view.tsx', import.meta.url)),
  'utf8',
);

test('打印隔离用 visibility,不用 display', () => {
  assert.ok(print, '找不到 @media print —— 打印能力本身没了');
  assert.match(print, /body \*\s*\{\s*visibility:\s*hidden/u,
    'display:none 会把布局重排一遍,一个 fixed 定位的对话框重排后可能整个消失');
  assert.match(print, /\[data-print-sheet\][\s\S]{0,80}visibility:\s*visible/u);
});

test('居中用的变换必须解掉 —— 否则单据被平移出纸面', () => {
  // 对话框靠 `left-1/2 top-1/2` + `-translate-x-1/2 -translate-y-1/2` 居中。只改定位不改
  // 变换,纸上就是一张跑到边缘外面去的单子,而屏幕上一切正常 —— 这类错只有真打一次才看得见。
  const sheet = print.match(/\[data-print-sheet\]\s*\{[\s\S]*?\}/u)?.[0] ?? '';
  assert.ok(sheet, '找不到单据本体那条规则');
  assert.match(sheet, /transform:\s*none/u);
  assert.match(sheet, /translate:\s*none/u, 'Tailwind v4 的 translate 工具写的是 `translate`,不是 `transform`');
});

test('屏幕上的滚动容器在纸上摊开', () => {
  // 对话框有 `max-height` + `overflow-y`,那是它在屏幕上能读完一张长表单的原因。
  // 不解开的话,打印出来只有第一屏 —— 一张缺了后半截的收据。
  assert.match(print, /max-height:\s*none\s*!important/u);
  assert.match(print, /overflow:\s*visible\s*!important/u);
});

test('操作控件不上纸', () => {
  assert.match(print, /\[data-print-hide\]/u);
  assert.match(print, /\[data-print-sheet\] button/u, '按钮在纸上既点不了又占地方');
});

test('抬头只为纸张存在 —— 屏幕上不画,纸上必须有', () => {
  // 一张不写明「哪个产品的哪条记录、什么时候打的」的纸不能用来对账,而屏幕上这些出处来自
  // 导航和地址栏,打印出来一个都不剩。
  assert.match(css, /\[data-print-only\]\s*\{\s*display:\s*none/u, '抬头不能出现在屏幕上');
  assert.match(print, /\[data-print-only\][\s\S]{0,60}display:\s*block\s*!important/u);
  assert.match(dialog, /data-print-only/u, '详情弹窗要画这个抬头');
  assert.match(dialog, /CONTRACT\.name/u, '抬头要写明是哪个产品');
  assert.match(dialog, /COPY\.printedAt/u, '以及什么时候打的');
});

test('详情弹窗是一张可打印的单据,且打印按钮不提交表单', () => {
  assert.match(dialog, /data-print-sheet/u);
  assert.match(dialog, /window\.print\(\)/u);
  // 页脚在一个可能含表单的对话框里 —— 少了 type="button" 就是一次提交。
  const button = dialog.match(/<button[^>]*onClick=\{\(\) => window\.print\(\)\}[\s\S]{0,200}?<\/button>/u)
    ?? dialog.match(/<button[\s\S]{0,300}?window\.print\(\)[\s\S]{0,200}?<\/button>/u);
  assert.ok(button, '找不到那个打印按钮');
  assert.match(button[0], /type="button"/u);
  // 页脚整体不上纸,所以这个按钮自己不必再标一次 —— 但页脚必须标。
  assert.match(dialog, /<DialogFooter data-print-hide/u);
});

test('打印文案是十二种语言,且两个表面共用一份', async () => {
  // `pick` 的口径:界面语言由契约决定,一句硬编码的中文在阿拉伯语产品上就是缺陷。
  // 共用一份的理由在 `copy.ts` 上:同一个能力在弹窗上叫「打印」、在详情页上叫别的,读起来
  // 就是两个功能,而十二种语言各抄一遍是十二次漂移的机会。
  const copy = await readFile(
    fileURLToPath(new URL('../template-fragment/structures/copy.ts', import.meta.url)), 'utf8');
  const printCopy = copy.match(/export const PRINT_COPY = \{[\s\S]*?\n\};/u)?.[0] ?? '';
  assert.ok(printCopy, '打印文案不在共享处');
  for (const tag of ['zh', 'en', 'ar', 'ja', 'ko', 'tr', 'fr', 'de', 'it', 'es', 'pt']) {
    assert.ok(printCopy.includes(`${tag}:`), `打印文案缺 ${tag}`);
  }
  for (const surface of [dialog, detail]) {
    assert.match(surface, /PRINT_COPY/u, '这个表面自己抄了一份文案');
  }
});

test('详情页也是一张可打印的单据 —— 收据未必开在弹窗里', () => {
  assert.match(detail, /data-print-sheet/u);
  assert.match(detail, /window\.print\(\)/u);
  assert.match(detail, /data-print-only/u, '详情页也要有抬头');
  assert.match(detail, /<div data-print-hide className=\{cn\('flex flex-wrap items-center border-t/u,
    '动作区不上纸');
});
