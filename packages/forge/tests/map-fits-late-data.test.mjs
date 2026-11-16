// 地图首屏停在世界视图：建图的 effect 不依赖 `data`，`map.on('load')` 里那次 fitBounds 只有在
// 数据已经到达时才有东西可框；数据晚一步，`latest.current` 是 null，return 之后没有任何地方
// 再框一次，而数据到达的 effect 只换图层。实测（餐厅站 Contatti，两个点在 Binasco）：首屏是
// 整个地球，读者得自己缩放才找得到餐厅。
import assert from 'node:assert/strict';
import path from 'node:path';
import test from 'node:test';
import { readFileSync } from 'node:fs';
import { fileURLToPath } from 'node:url';

const here = path.dirname(fileURLToPath(import.meta.url));
const src = readFileSync(path.join(here, '../../nocode/template-fragment/structures/geographic-map-view.tsx'), 'utf8');

test('the data effect frames the records when the map loaded before they arrived', () => {
  const dataEffect = src.slice(src.indexOf("if(cluster.current!==data.cluster)"), src.indexOf('[data,ready,available]'));
  assert.match(dataEffect, /!fitted\.current\s*&&\s*data\.bounds/u, 'the late-data path fits once');
  assert.match(dataEffect, /fitBounds\(data\.bounds/u);
  assert.match(dataEffect, /fitted\.current\s*=\s*true/u, 'and records that it did, so a poll refresh cannot steal the reader\'s zoom');
});

test('the load path still fits, and rebuilding the map clears the flag', () => {
  const load = src.slice(src.indexOf("map.on('load'"), src.indexOf("map.on('click'"));
  assert.match(load, /fitBounds\(current\.bounds/u);
  assert.match(load, /fitted\.current\s*=\s*true/u);
  assert.match(src, /setReady\(false\);fitted\.current=false;/u, 'a new map is a new frame');
});

test('only the first frame is automatic', () => {
  assert.equal((src.match(/fitted\.current\s*=\s*true/gu) ?? []).length, 2, 'load path and late-data path, and nothing else');
  const manual = src.slice(src.indexOf('const fit=()'), src.indexOf('useEffect'));
  assert.doesNotMatch(manual, /fitted\.current/u, 'the manual “show all” button is not gated by it');
});
