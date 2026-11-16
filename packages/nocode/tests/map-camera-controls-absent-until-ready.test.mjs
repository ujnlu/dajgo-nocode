// 地图未就绪时四个相机控件不画,而不是画成禁用:禁用态文字被判「对比度 1.74:1」,
// 而那行字是 `2D` —— 一个还不能按的按钮。同一条纪律已经写过:控件该缺席不该禁用。
import assert from 'node:assert/strict';
import test from 'node:test';
import { readFile } from 'node:fs/promises';

const FILE = new URL('../template-fragment/structures/geographic-map-view.tsx', import.meta.url);

test('the camera control group is gated on available && ready', async () => {
  const source = await readFile(FILE, 'utf8');
  assert.match(source, /\{available&&ready&&<div className="flex flex-wrap gap-2">/u);
  assert.match(source, /<\/div>\}\n   <\/header>/u, 'the gate closes around the whole group');
});

test('no camera button carries a disabled bound to readiness any more', async () => {
  const source = await readFile(FILE, 'utf8');
  const group = source.slice(source.indexOf('{available&&ready&&<div'), source.indexOf('</div>}\n   </header>'));
  assert.doesNotMatch(group, /disabled=\{!available\|\|!ready\}/u);
  assert.doesNotMatch(group, /disabled=\{!available\|\|!ready\|\|!data\?\.bounds\}/u);
  // 「显示全部」仍然按数据有没有边界来禁用 —— 那不是就绪状态,是这份数据画不出范围。
  assert.match(group, /disabled=\{!data\?\.bounds\}/u);
});
