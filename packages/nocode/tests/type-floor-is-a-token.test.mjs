// 手机上的字号地板,必须作用在 token 上而不是类名上。
//
// 「320px 抽样有 29 个有意义文本节点低于 14px,触发系统性小字号最高 rating 2 的门禁」——
// 一份交付的验收结论,而那份构建**已经带着**这条地板规则了。规则当时列的是 `.text-xs`,
// 而 Tailwind v4 把变体形式编译成 `.\[\&_th\]\:text-xs th`:选择器里根本没有 `.text-xs`,
// 类名规则一个都够不着。而 `[&_th]:text-xs` 正是一张生成页上 12px 文本最大的来源 ——
// 每个 List 页一张表,每张表一排列标题。
//
// 两个工具形式都编译成 `font-size: var(--text-xs)`(对 tailwindcss 4.2.2 实测,不是推测),
// 所以重定义那个变量同时盖住:写在元素上的、写在变体里的、以及**还没被写出来的**那些。
// 最后一条是类名清单永远给不了的性质,也是这个文件要钉住的那一条。
import assert from 'node:assert/strict';
import test from 'node:test';
import { readFile, readdir } from 'node:fs/promises';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { templateFile } from './paths.mjs';

const css = await readFile(await templateFile('client', 'src', 'index.css'), 'utf8');

// 小屏那一段。按 `max-width` 的 media 查询取,不按它在文件里的位置。
const phone = css.match(/@media \(max-width: 767\.98px\) \{[\s\S]*?\n\}/u)?.[0] ?? '';

test('地板在 token 上,不在类名清单上', () => {
  assert.ok(phone, '找不到小屏那段 media —— 地板规则本身没了');
  assert.match(phone, /--text-xs:\s*0\.875rem/u,
    '地板只列类名的话,够不到 `[&_th]:text-xs` 这种变体 —— 而表头是 12px 文本最大的来源');
  // 行高跟着走:只抬字号不抬行高,14px 的字坐在 16px 的行距上会切掉自己的下伸部。
  assert.match(phone, /--text-xs--line-height:/u);
});

test('不进 @layer —— Tailwind 的 theme 变量在 layer 里,压不过它就白写', () => {
  // `--text-xs: 0.75rem` 由 Tailwind 输出在 `@layer theme` 中,而 unlayered 规则胜过任何
  // layered 规则。把这段包进 `@layer` 会让它变成一条静默失效的规则 —— 文件在、门是绿的、
  // 手机上仍然 12px。
  const before = css.slice(0, css.indexOf(phone));
  const opened = (before.match(/@layer[^;{]*\{/gu) ?? []).length;
  const closed = (before.match(/\}/gu) ?? []).length;
  assert.ok(opened === 0 || closed >= opened,
    '小屏地板落在了一个还没闭合的 @layer 里,它会被 Tailwind 的 theme 变量压过');
});

test('任意值写法仍然按名字兜住 —— 它们不走 token', () => {
  // `text-[12px]` / `text-[0.8rem]` 编译成字面量,`var(--text-xs)` 到不了它们。
  // `[0.8rem]` 来自 vendored 的 `calendar.tsx`,是这个渲染器不拥有的那一类。
  for (const arbitrary of ['12px', '13px', '0.8rem']) {
    assert.ok(phone.includes(`text-\\[${arbitrary.replace('.', '\\.')}\\]`),
      `${arbitrary} 这种任意值不走 token,只能按类名兜`);
  }
});

test('那个漏洞是真的 —— 模板里确实有 token 才够得到的变体写法', async () => {
  // 前提可见:哪天一个变体形式都不剩了,这条会红,而它该红 —— 那时要重述的是理由,
  // 不是把断言删掉。
  const dirs = [
    fileURLToPath(new URL('../template-fragment/structures/', import.meta.url)),
    await templateFile('client', 'src', 'components', 'ui'),
  ];
  let variants = 0;
  for (const dir of dirs) {
    for (const name of await readdir(dir).catch(() => [])) {
      if (!/\.tsx?$/u.test(name)) continue;
      const source = await readFile(path.join(dir, name), 'utf8');
      variants += (source.match(/\[&[^\]]*\]:text-xs/gu) ?? []).length;
    }
  }
  assert.ok(variants > 0,
    '一个变体写法都没有的话,类名清单本来就够用了 —— 这条规则的理由要重写');
});
