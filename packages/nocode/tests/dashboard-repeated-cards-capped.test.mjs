// 「把你的实体逐个列一遍」是有上限的,而这条上限此前没有任何测试钉着。
//
// 它答的是一份家庭记账交付被判下来的这一条:「仪表盘约 4721px，反复出现体量相近的圆角区块，
// 层级变化有限」,证据是「桌面完整仪表盘纵向包含日历、趋势、两个分布图和六个实体清单卡,
// 重复模板占较大篇幅」。仪表盘上每一条带子都是自我拒绝的(没有日期就不画月份、没有状态机就
// 不画环),只有这一格不是 —— 八个实体就是八张长得一样的卡片,也正是那 4721px 里最长的一段。
//
// 现在的产物实测:同样八个实体、同一条兜底分支,桌面 1440px 下 1911px / 2.1 屏,没有任何
// 一组 ≥3 的同形重复块。这个文件是不让它退回去。
import assert from 'node:assert/strict';
import { readFile } from 'node:fs/promises';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import test from 'node:test';

// 和这个目录里每一份测试同一种解析:`../` 从这个文件所在的 tests/ 走一级,而不是拼一条
// 只在开发检出下成立的路径 —— 装好的技能里那条路解析不到,`package-completeness` 会报。
const ROOT = path.dirname(path.dirname(fileURLToPath(import.meta.url)));
const structure = name =>
  readFile(path.join(ROOT, 'template-fragment/structures', name), 'utf8');

// 读那一格自己的写法,而不是全文里任意一个 `slice`:这个文件里另有一处 `slice(0, 3)`
// (顶部的读数带),两者是两个决定,混在一起量等于两边都测不准。
const capOf = source => {
  const grid = /\{entities\.slice\(0, (\d+)\)\.map\(\(entity, index\) => \(/gu;
  return [...source.matchAll(grid)].map(match => Number(match[1]));
};

test('生成出来的实体格子有上限，而不是有几个实体画几张卡', async () => {
  const view = await structure('dashboard-view.tsx');
  const caps = capOf(view);
  assert.ok(caps.length > 0, '那一格不再按上限切 —— 八个实体会画成八张同形卡');
  for (const cap of caps) {
    assert.ok(cap >= 2 && cap <= 6,
      `上限 ${cap} 不是一个「一页承得住几个同级读数」的答案`);
  }
});

// 同一个问题只该有一个答案。`SummaryTiles` 早就为「一页放几个同级读数」挑过一个数,而这一格
// 后来才补上;两处各挑各的,就会出现四个计数瓦片配六张清单卡这种自相矛盾的页面。
test('实体格子和读数瓦片用同一个数', async () => {
  const view = await structure('dashboard-view.tsx');
  const summary = await structure('dashboard-summary.tsx');
  const tiles = /entities\.slice\(0, (\d+)\)/u.exec(summary);
  assert.ok(tiles, 'SummaryTiles 不再切上限 —— 这条对照没有了参照物');
  assert.ok(capOf(view).includes(Number(tiles[1])),
    `实体格子的上限要和读数瓦片的 ${tiles[1]} 一致：同一个问题只该有一个答案`);
});
