// 两个「文档承诺了、实现没有」的键，来自同一个产品目录。
//
// 1) `filterFields`：`payload-help` 一直写着「a chooser for a closed set, **a box for free
//    text**」，而 `record-filter-controls.tsx` 只有日期区间和 `<select>` 两种形态，选项由
//    当前页每一条记录的值拼出来。于是把条形码或产品名声明成筛选列，得到的是一个「每行一
//    个选项」的下拉——比不筛还糟，而请求逐字要的是「输入条形码，列表过滤出对应产品」。
// 2) 卡片的状态色边：`stateEdge` 只在 summary 里找带状态的列，而 `cardExcluded` 在列表按
//    状态分组时恰好把那一列从 summary 里拿掉。两件事都对，合起来就是——按状态分组的卡片
//    列表，每张卡都是同一个中性边。实测于一份要求「售罄黄、开启绿、关闭红」的目录。
import assert from 'node:assert/strict';
import test from 'node:test';
import { readFile } from 'node:fs/promises';

import { filterRecordSet } from '../template-fragment/structures/record-filtering.ts';

const S = new URL('../template-fragment/structures/', import.meta.url);
const read = file => readFile(new URL(file, S), 'utf8');

test('a free-text filter matches by substring, case- and locale-insensitively', () => {
  const rows = [
    { stokKodu: '8680001000017', urunAdi: 'Kablosuz kulaklık · gürültü engelleme' },
    { stokKodu: '8680001000031', urunAdi: 'Powerbank 20.000 mAh' },
    { stokKodu: '8680001000123', urunAdi: 'HDMI kablo 2.1 · 2 metre' },
  ];
  // 条形码：输入完整值只剩一条。
  assert.deepEqual(
    filterRecordSet(rows, { stokKodu: { text: '8680001000031' } }).map(r => r.stokKodu),
    ['8680001000031'],
  );
  // 名称：子串，且大小写无关 —— `kablo` 要能同时找到 `Kablosuz` 和 `kablo`。
  assert.equal(filterRecordSet(rows, { urunAdi: { text: 'kablo' } }).length, 2);
  // 扫码枪常带一个尾随空格，那不该变成一个匹配不到任何东西的筛选。
  assert.equal(filterRecordSet(rows, { stokKodu: { text: ' 8680001000017 ' } }).length, 1);
  // 空串不是筛选。
  assert.equal(filterRecordSet(rows, { urunAdi: { text: '   ' } }).length, 3);
  // 和闭集、日期区间并存：三者是且的关系，互不吞并。
  assert.equal(
    filterRecordSet([...rows, { stokKodu: 'X', urunAdi: 'kablo', tur: 'Fire' }],
      { urunAdi: { text: 'kablo' }, tur: { value: 'Fire' } }).length, 1);
});

test('the filter band draws a box for free text and keeps the chooser for a closed set', async () => {
  const source = await read('record-filter-controls.tsx');
  assert.match(source, /const FREE_TEXT_TYPES = new Set\(\["text", "longText", "email", "url", "phone"\]\);/u);
  // 有 `options` 的列仍然是下拉：一个状态列用输入框筛是把闭集当散文。
  assert.match(source, /if \(\(field\.options \?\? \[\]\)\.length > 0\) return false;/u);
  assert.match(source, /freeText\(field\) \? \(/u, '自由文本分支要排在日期与下拉之前');
  assert.match(source, /type="search"/u);
  assert.match(source, /set\(field\.name, "text", event\.target\.value\)/u);
});

test('the card colour edge survives a list grouped by the very state it colours', async () => {
  const cards = await read('record-cards.tsx');
  const list = await read('entity-list-view.tsx');
  // 色边读的是一个单独传进来的列，而不是 summary —— summary 会因为分组被拿走那一列。
  assert.match(cards, /readonly edgeField\?: DeclaredField \| null;/u);
  assert.match(cards, /for \(const field of \[\.\.\.\(edgeField \? \[edgeField\] : \[\]\), \.\.\.summary\]\)/u);
  assert.match(cards, /stateEdge\(entity, record, summary, chipStates, props\.edgeField\)/u);
  // 上游按「视图的 colorField，否则实体的生命周期列」解析，两者都认。
  assert.match(list, /const declared = typeof view\.colorField === 'string'/u);
  assert.match(list, /const name = declared \|\| lifecycle\?\.field \|\| '';/u);
  assert.match(list, /edgeField=\{edgeField\}/u);
  // 而 `cardExcluded` 仍然在分组时把状态列移出 summary —— 那一半是对的，别顺手改掉。
  assert.match(list, /\.\.\.\(stateGroups \? \[lifecycle\?\.field \?\? ''\] : \[\]\)/u);
});
