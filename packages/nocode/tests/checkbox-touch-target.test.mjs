// 行选择复选框的命中区必须是**元素自己的矩形**,不是伪元素撑出来的。
//
// 一份交付的事件控制台在可读性/可达性上被记了三条警告,第一条是「16px table checkboxes」。
// 第一版的答法是 `relative before:absolute before:-inset-[15px]`:指针确实点得中(实测水平
// 可达 43px),但验收那道门读的是元素的 `getBoundingClientRect()`,`::before` 不进这个矩形 ——
// 矩形答的仍是 16。缓解措施做了,门看不见,连着 24 份交付里每一份都记了这一条 0.5。
//
// 2026-09-10 在真实渲染里量了四个变体:
//
//   变体                        矩形     视觉框   行高    表头
//   A 第一版 size-4 + inset-15  16x16     16     36.6    40
//   B 根撑到 size-11            44x44     20     61      49.1   ← 行高 +67%
//   C 只抬到 size-5             20x20     20     38.6    40     ← 仍然 < 44
//   D 44px + 负块向边距         44x44     20     36.6    40     ← 取这个
//
// B 不能要:首屏层级刚修好,再把每一行顶高 67% 就是拿一分换一分。
import assert from 'node:assert/strict';
import test from 'node:test';
import { readFile } from 'node:fs/promises';
import path from 'node:path';
import { fileURLToPath } from 'node:url';

const ROOT = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..');
const structure = name => readFile(path.join(ROOT, 'template-fragment/structures', name), 'utf8');

// 声明可能断成好几行拼接,先拼回一整串再判,免得断行位置影响断言。
async function token() {
  const design = await structure('design-system.ts');
  const decl = /export const CHECKBOX_TOUCH = ([\s\S]*?);\n/u.exec(design)?.[1] ?? '';
  assert.ok(decl, 'CHECKBOX_TOUCH 没读出来');
  return decl.replace(/['"\n+]/gu, ' ').replace(/\s+/gu, ' ').trim();
}

test('矩形本身就是 44px,不再靠伪元素撑', async () => {
  const classes = await token();
  assert.match(classes, /(?:^| )size-11(?: |$)/u,
    '门读的是根元素的矩形,不是 ::before —— 根元素必须真的是 44x44');
  assert.doesNotMatch(classes, /before:-inset-\[\d+px\]/u,
    '第一版:指针够得着但矩形答 16,24 份交付里每份都记了 0.5');
  assert.match(classes, /(?:^| )relative(?: |$)/u, '视觉框那个伪元素要有定位上下文');
});

test('行高一个像素都不动 —— 负块向边距把 44px 的布局高度收回到 16px', async () => {
  const classes = await token();
  assert.match(classes, /(?:^| )-my-3\.5(?: |$)/u,
    '44 − 28 = 16,正好是第一版那个 16px 盒占的位置;少了这条行高会从 36.6 涨到 61');
});

test('视觉框由 ::before 画,根元素自己不画任何东西', async () => {
  const classes = await token();
  for (const [pattern, why] of [
    [/before:size-5/u, '看得见的方框是 20px'],
    [/before:absolute/u, '视觉框脱离文档流,否则它又会去顶行高'],
    [/before:inset-0/u, '居中靠 inset-0 + m-auto'],
    [/before:m-auto/u, '自动外边距在 rtl 下不用翻,而 left-1/2 + -translate-x 要翻两次'],
    [/before:border(?!-)/u, '方框的边画在伪元素上'],
    [/data-\[state=checked\]:before:bg-primary/u, '勾选时填的是那个 20px 方框'],
    [/(?:^| )border-0(?: |$)/u, '根元素不能自己画边 —— 那会是一个 44px 的框'],
    [/(?:^| )shadow-none(?: |$)/u, '基础组件的 shadow-xs 会描出 44px 的轮廓'],
  ]) {
    assert.match(classes, pattern, why);
  }
});

test('根元素的底色在所有配色下都取消,而且不是用 dark: 去答', async () => {
  const classes = await token();
  // 基础组件带 `dark:bg-input/30` 和 `dark:data-[state=checked]:bg-primary`。两条都带
  // variant,tailwind-merge 归不到同一个 key,不用 important 就盖不掉。
  assert.match(classes, /(?:^| )bg-transparent!(?: |$)/u,
    '暗色下会露出一个 44px 的方块;important 是一次性取消,不是对暗色多一种意见');
  assert.match(classes, /data-\[state=checked\]:bg-transparent!(?: |$)/u,
    '勾选时更明显 —— 那会是 44x44 的实心块');
  assert.doesNotMatch(classes, /\bdark:/u,
    '这个渲染器不许手写配色:包的 token 自己会翻,一个 dark: 会把一种暗色钉给全部 416 个包');
});

test('勾要在填充之上 —— ::before 是绝对定位的,会压住静态子节点', async () => {
  const classes = await token();
  assert.match(classes, /\[&>span\]:relative/u,
    '实测:勾中心处最上层是根元素而不是 svg,截图里只剩一个实心方块');
  assert.match(classes, /\[&>span\]:z-10/u, '提成定位元素还要给层级,否则同层看顺序');
});

test('量出来的取舍写在源码里,下一个人不用重量一遍', async () => {
  const design = await structure('design-system.ts');
  const note = design.slice(0, design.indexOf('export const CHECKBOX_TOUCH ='));
  assert.match(note, /getBoundingClientRect/u, '门读的是什么 —— 这是整件事的由来');
  assert.match(note, /61/u, 'B 变体的行高代价要留个数,否则下一个人还会去撑根元素');
  assert.match(note, /36\.6/u, 'D 变体行高不变也要留数');
  assert.match(note, /绘制顺序|层序/u, '勾被盖住那个坑要写下来');
});

test('表格里两个复选框都拿到了它', async () => {
  const table = await structure('record-table.tsx');
  const boxes = [...table.matchAll(/<Checkbox\n([\s\S]*?)\/>/gu)];
  assert.equal(boxes.length, 2, '全选一个、每行一个 —— 数量变了就得重读这条');
  for (const [, body] of boxes) {
    assert.match(body, /className=\{CHECKBOX_TOUCH\}/u, '每一个都要有命中区');
  }
  // 不能包一层:`table.tsx` 的 `[&>[role=checkbox]]:translate-y-[2px]` 和
  // `[&:has([role=checkbox])]:pr-0` 都按直接子元素选,包一层会把两条都打掉。
  assert.doesNotMatch(table, /<label[^>]*>\s*\{?\s*<Checkbox/u, '不要用外包一层的做法');
});
