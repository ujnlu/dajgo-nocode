// 拆分要在授权之前说，而且只在 forge 自己说了「两个产品」的时候说。
//
// 实测的那次运行拿到了 `TWO_PRODUCTS` + `AUDIENCE_CONFLICT`，仍然按一个根写了 461 行
// payload，被 `derive` 以 audience 冲突拒绝，8 分 44 秒作废。这条注记是那一刻缺的那句话。
import assert from 'node:assert/strict';
import test from 'node:test';

import { declaresTwoProducts, splitNote } from '../scripts/two-product-split.mjs';

const HYBRID = {
  status: 'ok',
  packs: ['tob/restaurant-management', 'toc/toc-restaurant'],
  audience: 'hybrid',
  TWO_PRODUCTS: 'the request labels two products and describes each separately.',
  AUDIENCE_CONFLICT: 'the request declares both toB and toC explicitly',
};

test('a single-audience brief says nothing at all', () => {
  const single = { status: 'ok', packs: ['tob/restaurant-management'], audience: 'tob' };
  assert.equal(declaresTwoProducts(single), false);
  assert.equal(splitNote(single), null);
  assert.equal(splitNote(null), null);
  assert.equal(splitNote('not json'), null);
});

test('either marker alone is enough — forge emits them independently', () => {
  assert.equal(declaresTwoProducts({ TWO_PRODUCTS: 'x' }), true);
  assert.equal(declaresTwoProducts({ AUDIENCE_CONFLICT: 'x' }), true);
});

test('the note names one root per resolved pack, keyed by the pack own audience prefix', () => {
  const note = splitNote(HYBRID);
  assert.deepEqual(note.roots.map(root => root.audience), ['tob', 'toc']);
  assert.deepEqual(note.roots.map(root => root.pack), HYBRID.packs);
  for (const root of note.roots) assert.match(root.brief, /nocode brief \.\/app-(tob|toc) --prompt-stdin/u);
});

test('two roots come with the flags that keep them one backend', () => {
  const note = splitNote(HYBRID);
  // 这两个标志是「两个根不等于两份数据」唯一可打出来的写法；漏掉它们，消费端下的单
  // 就不是运营端确认的那一单。
  assert.match(note.sharedBackend, /--data-dir/u);
  assert.match(note.sharedBackend, /--no-seed/u);
});

test('the cost it names is the refusal that actually arrives, and when it arrives', () => {
  const note = splitNote(HYBRID);
  assert.match(note.why, /DERIVE_INVALID/u);
  assert.match(note.why, /after\* the authoring turn/u);
});

test('a hybrid brief that resolved no pack pair still names both roots', () => {
  const note = splitNote({ TWO_PRODUCTS: 'x', packs: [] });
  assert.deepEqual(note.roots.map(root => root.audience), ['tob', 'toc']);
  assert.deepEqual(note.roots.map(root => root.pack), [undefined, undefined]);
});
