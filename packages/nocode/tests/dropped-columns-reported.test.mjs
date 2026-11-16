import assert from 'node:assert/strict';
import test from 'node:test';

import { droppedColumnNote } from '../scripts/data-profile.mjs';

// 交付之后用户自己发现的第一件事:「我原来有购买猫粮的链接的,现在没了」。
// 那一列在源文件里大半行有值,在 `fieldMap` 里是一个 `null`,而从映射写完到交付,
// 没有任何一处再提过它 —— 丢一列是个决定,而这个决定做完就无声无息了。
const profile = {
  files: [
    {
      path: 'cat-supplies.csv',
      rows: 14,
      columnDigests: [
        '序号 number 14/14 14u unique',
        '名称 text 14/14 12u',
        '购买链接 url 11/14 11u',
        '付款日期 text 0/14 0u',
      ],
    },
    {
      path: 'computer-monitor-inventory.csv',
      rows: 12,
      columnDigests: ['购买数量（1.19） number 3/12 3u', '备注 text 2/12 2u'],
    },
  ],
};

test('有值却被映射成 null 的列被点名,按有值行数排序', () => {
  const note = droppedColumnNote({
    sources: [
      { path: 'cat-supplies.csv', fieldMap: { 序号: 'serial', 名称: 'name', 购买链接: null, 付款日期: null } },
      { path: 'computer-monitor-inventory.csv', fieldMap: { ' 购买数量（1.19）': null, 备注: 'remark' } },
    ],
  }, profile);

  // 一行都没有值的列不算损失 —— 文档就是教人把它们映射成 null 的。
  assert.equal(note.count, 1);
  assert.deepEqual(note.columns, [
    { file: 'cat-supplies.csv', column: '购买链接', type: 'url', filled: '11/14' },
  ]);
  assert.match(note.detail, /cat-supplies\.csv\.购买链接 \(11\/14\)/u);
  // 说清楚这是「档案里有、产品里没有」,不是「产品坏了」。
  assert.match(note.detail, /in the archive and nowhere in the product/u);
  assert.match(note.decide, /redomain/u);
});

test('列名带空格时,填充率仍然解析得出来', () => {
  const note = droppedColumnNote(
    { sources: [{ path: 'a.csv', fieldMap: { 'purchase link': null } }] },
    { files: [{ path: 'a.csv', rows: 9, columnDigests: ['purchase link url 7/9 7u'] }] },
  );
  assert.deepEqual(note.columns, [{ file: 'a.csv', column: 'purchase link', type: 'url', filled: '7/9' }]);
});

test('每一列都接上字段时,没有话要说', () => {
  assert.equal(droppedColumnNote(
    { sources: [{ path: 'cat-supplies.csv', fieldMap: { 序号: 'serial', 名称: 'name' } }] },
    profile,
  ), null);
});

test('映射或剖析缺席时不炸', () => {
  assert.equal(droppedColumnNote(null, null), null);
  assert.equal(droppedColumnNote({ sources: [{ path: 'missing.csv', fieldMap: { x: null } }] }, profile), null);
});
