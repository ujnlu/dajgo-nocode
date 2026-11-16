// 计数行在侧栏里的位置，以及为什么不能用 CSS 排。
//
// 「共 N 个页面」删不掉：浏览器 QA 对大导航要求页面上有一个**可见**的、带
// `data-navigation-total` 且文字含该数字的元素。但它坐在搜索框和第一个目的地之间时，
// 解释的是一个不存在的折叠——侧栏传 `collapse={false}`，24 个目的地一个不少。
//
// 修法是让 `ViewNav` 用 `countPlacement="end"` 把它渲染在 `<nav>` 之后。这里钉住的是两条
// 真机上量出来的约束，二者都不是读代码能看出来的。
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import path from 'node:path';
import test from 'node:test';
import { fileURLToPath } from 'node:url';

const ROOT = path.dirname(path.dirname(fileURLToPath(import.meta.url)));
const SIDEBAR = readFileSync(path.join(ROOT, 'template-fragment/structures/sidebar-nav.tsx'), 'utf8');

test('侧栏让 ViewNav 把计数行渲染在列表之后', () => {
  const call = /<ViewNav[\s\S]*?\/>/u.exec(SIDEBAR)?.[0] ?? '';
  assert.match(call, /countPlacement="end"/u,
    '侧栏必须显式要求计数行排在末尾；缺了它就回到搜索框正下方');
  assert.match(call, /collapse=\{false\}/u, '前提：侧栏确实不折叠，否则这条位置约束不成立');
});

test('滚动容器不能是 flex 列——那会把导航压扁', () => {
  // 实测：给这个容器加 `flex flex-col`（当时是为了让 `order-last` 生效），`<nav>` 就成了
  // 可收缩的 flex 子项，24 条链接的导航被压成 169px 高，链接溢出到盒子外面继续画，计数行
  // 于是排在「压扁后的 nav」之后 —— 也就是列表中间。去掉之后 nav 恢复 1102px 自然高度。
  const scroller = /className=\{cn\(\s*'([^']*overflow-y-auto[^']*)'/u.exec(SIDEBAR)?.[1] ?? '';
  assert.ok(scroller, '前提：找得到那个 overflow-y-auto 的滚动容器');
  assert.doesNotMatch(scroller, /\bflex-col\b/u,
    '滚动容器一旦变成 flex 列，<nav> 会被压缩，计数行就落到列表中间');
  // 只看真正会进 class 的那个常量，不看解释它为何无效的注释——第一版断言正是被自己的
  // 注释匹配上而误红的。
  const footer = /const COUNT_FOOTER = ([\s\S]*?);\n/u.exec(SIDEBAR)?.[1] ?? '';
  assert.ok(footer, '前提：找得到 COUNT_FOOTER 常量');
  assert.doesNotMatch(footer, /order-last/u,
    'CSS order 在这里无效：计算样式确实是 order:9999，元素仍留在滚动内容顶部');
  assert.doesNotMatch(footer, /\bflex-col\b/u, 'COUNT_FOOTER 也不该再把容器变成 flex 列');
});

test('计数行按页脚呈现：上边距、分隔线、轨道底色', () => {
  for (const cls of ['mt-2', 'border-t', 'pt-2']) {
    assert.match(SIDEBAR, new RegExp(`\\[&>p\\[data-navigation-total\\]\\]:${cls}\\b`, 'u'), `缺 ${cls}`);
  }
  assert.match(SIDEBAR, /\[&>p\[data-navigation-total\]\]:bg-\[var\(--business-rail-surface/u,
    '底色要用轨道自己的 token，不能透出列表');
});
