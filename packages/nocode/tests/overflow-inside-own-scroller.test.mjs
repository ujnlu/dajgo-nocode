import assert from 'node:assert/strict';
import { readFile } from 'node:fs/promises';
import test from 'node:test';
import { fileURLToPath } from 'node:url';

const probe = fileURLToPath(new URL('../scripts/lib/visual-probe.mjs', import.meta.url));

// 一张宽表放进 overflow-x: auto 的盒子里横滚,是这套东西**自己推荐**的解法:
// `visual-score.mjs` 的 fix 原话是「give the widest element a min-width of 0
// (or overflow-x: auto on its own scroller)」,同一文件里缩放那条判据也写着
// 「局部容器自己滚是允许的，整页滚不行」。只有元素级那一条不认,于是照着提示做完的产品
// 照旧被判溢出 —— 而 overflow 在移动视口是 blocker,还在 DISQUALIFYING 里。
// 实测一份 14 视图的产品:390px 下整页 scrollWidth === clientWidth(根本没横向滚动),
// 判据仍报出 10 条。
test('an element inside its own horizontal scroller is not page overflow', async () => {
  const source = await readFile(probe, 'utf8');
  assert.match(source, /inOwnScroller/u, '溢出采集要先问它在不在自己的滚动盒子里');
  const guard = /const inOwnScroller = \(\(\) => \{[\s\S]*?\}\)\(\);/u.exec(source)?.[0] ?? '';
  assert.ok(guard, 'inOwnScroller 要是一个就地求值的判断');
  assert.match(guard, /overflowX/u);
  assert.match(guard, /scrollWidth > node\.clientWidth/u, '只认真的能滚的盒子，不认光声明了 overflow 的');
  // 整页那一层不算：html/body 滚就是「整页滚」，那正是这条判据要抓的东西。
  assert.match(guard, /node !== document\.body && node !== document\.documentElement/u);
  const push = /if \(rect\.right > document\.documentElement\.clientWidth \+ 1[\s\S]{0,200}?\) \{/u.exec(source)?.[0] ?? '';
  assert.match(push, /!inOwnScroller/u, '判断要接进 overflowing 的收集条件');
});
