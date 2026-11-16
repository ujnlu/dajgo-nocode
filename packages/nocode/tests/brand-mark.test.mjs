// 徽标印字母组合，不只印第一个字符。
import assert from 'node:assert/strict';
import test from 'node:test';

import { brandMonogram } from '../template-fragment/structures/brand-mark.ts';

test('开头的缩写词整个用上', () => {
  assert.deepEqual(brandMonogram('LR Automação 企业管理平台'), ['L', 'R']);
  assert.deepEqual(brandMonogram('ERP Central'), ['E', 'R', 'P']);
});

test('拉丁名取前两个词的首字母，一个词只取一个', () => {
  assert.deepEqual(brandMonogram('Homérico Frotas'), ['H', 'F']);
  assert.deepEqual(brandMonogram('Lawvia Pro'), ['L', 'P']);
  assert.deepEqual(brandMonogram('Crockpay'), ['C']);
});

test('非拉丁名字保留一个字符，空名字给占位', () => {
  assert.deepEqual(brandMonogram('宴请酒店运营台'), ['宴']);
  assert.deepEqual(brandMonogram('   '), ['·']);
  assert.deepEqual(brandMonogram(undefined), ['·']);
});
