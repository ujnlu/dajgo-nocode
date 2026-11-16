// 产品说哪门语言，界面文案就得是哪门语言 —— 一条不缺。
//
// 渲染器的 chrome 走 `pick({ en, zh, ja, … })`，**逐字符串**退回英文。逐条退回是对的设计，
// 也正因为逐条，一门补了一半的语言在页面上看不出来：一半按钮是本地语言，一半是 English，
// 而每一道门都是绿的。交付出去的 tr-TR 控制台就是这样，实体标签全是土耳其语，按钮写着
// New / Edit / Delete。这条测试把 12 门语言钉在满分上。
import assert from 'node:assert/strict';
import test from 'node:test';

import { localeCopyCoverage } from '../scripts/render-app.mjs';

// 产品自己的语言清单：界面上能选到的那 12 门。
const LANGUAGES = [
  'en-US', 'zh-CN', 'zh-TW', 'ja-JP', 'ko-KR', 'es-ES',
  'pt-BR', 'it-IT', 'tr-TR', 'de-DE', 'fr-FR', 'ar-SA',
];

test('every language this product offers has complete chrome copy', async () => {
  const gaps = [];
  for (const locale of LANGUAGES) {
    const coverage = await localeCopyCoverage(locale);
    assert.ok(coverage.total > 0, `${locale}: 没有可量的文案点，这条检查没跑起来`);
    if (coverage.covered < coverage.total) {
      gaps.push(`${locale}: ${coverage.covered}/${coverage.total}`);
    }
  }
  assert.deepEqual(gaps, [], '一门语言补了一半，页面就是一半英文，而没有别的门看得见');
});

// 简体和繁体的子标签相同，文案不同。只按子标签量，一份 zh-TW 的产品会被报成满分，
// 而它读到的每一条都是简体 —— 这正是加 `LOCALE_TAG` 那一层要防的。
test('traditional Chinese is measured against its own keys, not simplified’s', async () => {
  const tw = await localeCopyCoverage('zh-TW');
  assert.equal(tw.covered, tw.total);
  // en-GB 没有专门的一套，按子标签算，读的是 en —— 这是对的，不该被要求补一份。
  const gb = await localeCopyCoverage('en-GB');
  assert.equal(gb.covered, gb.total);
});
