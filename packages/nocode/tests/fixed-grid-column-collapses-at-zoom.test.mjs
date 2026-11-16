// 媒体查询看不见 `zoom`，所以 `sm:` 上的固定列宽会在 200% 缩放下压塌相邻列。
//
// 浏览器放大到 200% 时，视口仍按 1440px 匹配媒体查询 —— `sm:` 照常生效 —— 而**布局盒**
// 只剩一半。`grid gap-1 sm:grid-cols-[9rem_1fr]` 于是实测宽 168px，第一列的 `9rem` 要
// 288px，`1fr` 被挤成 **0 宽**，坐在里面的图片缩略图（最小 96px）捅到 1556px。
//
// 实测（产品管理系统 /product-detail，body zoom=2）：
//   修前 scrollWidth 1556 > clientWidth 1440，`judge --url` 报 zoom/major，90 分；
//   修后 scrollWidth 1440 = clientWidth 1440，zoom/major 消失，97 分。
//
// 判据钉的是**写法**而不是那一次的像素：任何 `grid-cols-[<固定长度>_1fr]` 都会重演它，
// 而两列都写 `minmax(0,…)` 让标签列可缩、值列不塌，`sm:` 以下的单列形态一个字不动。
import assert from 'node:assert/strict';
import test from 'node:test';
import { readdir, readFile } from 'node:fs/promises';
import path from 'node:path';

const DIR = path.join(import.meta.dirname, '../template-fragment/structures');
// `1fr` 紧跟在一个固定长度（rem/px/em/ch）后面，且那个固定长度没有被 minmax 包住。
const RIGID = /grid-cols-\[(?!minmax)[^\]]*?\d+(?:rem|px|em|ch)_1fr\]/u;

test('没有网格把固定列宽和 1fr 直接并排 —— 那会在 200% 缩放下压塌值列', async () => {
  const offenders = [];
  for (const name of await readdir(DIR)) {
    if (!name.endsWith('.tsx') && !name.endsWith('.ts')) continue;
    // 注释里引用这个写法是在解释它，不是在用它 —— 这个目录的注释密度很高，
    // 逐行判「以 // 开头」漏得掉 JSX 注释块的续行，所以先把注释整块剥掉再扫。
    const source = (await readFile(path.join(DIR, name), 'utf8'))
      .replace(/\{\/\*[\s\S]*?\*\/\}/gu, '')
      .replace(/\/\*[\s\S]*?\*\//gu, '')
      .replace(/^\s*\/\/.*$/gmu, '');
    for (const line of source.split('\n')) {
      const hit = RIGID.exec(line);
      if (hit) offenders.push(`${name}: ${hit[0]}`);
    }
  }
  assert.deepEqual(offenders, [],
    '把两列都写成 minmax(0,…)：固定列可缩，1fr 列不塌');
});

test('详情弹窗那条网格确实用了 minmax', async () => {
  const source = await readFile(path.join(DIR, 'record-detail-dialog.tsx'), 'utf8');
  assert.match(source, /sm:grid-cols-\[minmax\(0,9rem\)_minmax\(0,1fr\)\]/u);
});
