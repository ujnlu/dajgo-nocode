// 「其他行业有没有同样的问题」——这条把它变成每次构建都在回答的数字，而不是等下一张截图。
//
// 这个仓库修选图问题的方式一直是被截图驱动的：支付通道配沙拉、法拍房源配渐变、无人机航线
// 配人像。每一条都真实，每一条也都只是分布里的一个点。对全语料跑同一套 `photosFor`，落点
// 就是可数的：
//
//   entity       实体自己的词命中了标签 —— 对的
//   product      实体没命中，退到产品主题 —— 沙拉配支付通道就是这一档
//   *-weak       只命中了一个弱键 —— 猜的
//   neutral      纹理 —— 什么都不断言，在没有可拍主体时是诚实的
//
// 所以这里钉的是**棘轮**而不是快照：猜测（product + 两个 weak）只许减少，强匹配只许增加。
// 一个新标签、一个新键、一次词表收窄，都会立刻在这两个数字上显形。
import assert from 'node:assert/strict';
import test from 'node:test';

import { photosFor } from '../scripts/photo-library.mjs';
import { allPacks } from './paths.mjs';

const IMAGE_TYPES = new Set(['image', 'photo', 'picture']);

async function tierCensus() {
  const tally = { entity: 0, product: 0, 'entity-weak': 0, 'product-weak': 0, neutral: 0, configuration: 0 };
  const guesses = [];
  for (const pack of await allPacks()) {
    for (const entity of pack.entities ?? []) {
      const images = (entity.fields ?? [])
        .filter(field => IMAGE_TYPES.has(String(field?.type ?? '').toLowerCase()));
      if (images.length === 0) continue;
      const subject = `${entity.label ?? ''} ${entity.name} ${images[0].label ?? ''} ${images[0].name}`;
      const { tier, matched } = photosFor(subject, pack.pack);
      tally[tier] = (tally[tier] ?? 0) + 1;
      if (tier !== 'entity' && tier !== 'neutral' && tier !== 'configuration') {
        guesses.push(`${tier}/${matched} ${entity.label ?? entity.name}·${images[0].label ?? images[0].name} [${pack.pack}]`);
      }
    }
  }
  return { tally, guesses, total: Object.values(tally).reduce((a, b) => a + b, 0) };
}

test('选图落点在全语料上不许退步', async () => {
  const { tally, guesses, total } = await tierCensus();
  assert.ok(total > 150, `语料没读全：只看到 ${total} 个声明图片字段的实体`);

  // 基线量于 2026-08-30，就在单字 CJK 复合词守卫落地之后。
  // 只许往好的方向走：猜测变少、强匹配变多。
  assert.ok(guesses.length <= 35,
    `退到产品级或弱匹配的实体从 35 涨到了 ${guesses.length}——多出来的每一个都会拿到别的主题的照片：\n  `
    + guesses.slice(0, 6).join('\n  '));
  assert.ok(tally.entity >= 47,
    `实体强匹配从 47 掉到了 ${tally.entity}，说明某个标签或某个键被收窄过头了`);
});

test('单字 CJK 键不再在复合词里制造新的猜测', async () => {
  // 守卫本身在 nocode.test.mjs 里按四个已知词钉过；这条问的是相反的方向——语料上有没有
  // *新的* 复合词误命中冒出来。它不点名具体的词，只要求这一族的总量不增长。
  const { guesses } = await tierCensus();
  const singleCharHits = guesses.filter(line => /^(entity|product)-weak\/[一-龥] /u.test(line));
  assert.ok(singleCharHits.length <= 9,
    `靠单个汉字命中的猜测从 9 涨到了 ${singleCharHits.length}：\n  ` + singleCharHits.join('\n  '));
});
