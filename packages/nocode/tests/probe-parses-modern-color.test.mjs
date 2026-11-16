// `getComputedStyle` 对同一个颜色有两种序列化,判据必须都认。
//
// 一个产品的色板经 `oklch` / `color-mix` 求值后,Chrome 回的是 `color(srgb 0.9 0.92 0.95)`。
// 探针原先只认 `rgb()`,于是那些控件的 `filled` 是 false、`backgroundDistance` 是 null,
// 而 `primaryControls` 要求两者都成立 —— 页面上明明有实心主按钮,判据数出来是零。
// 实测:同一份渲染器,主色序列化成 `rgb(36,122,94)` 的产物零扣分,序列化成 `color(srgb …)`
// 的产物吃了六条 `cta major`。差别只在浏览器怎么写这个颜色。
import assert from 'node:assert/strict';
import test from 'node:test';
import { probeSource } from '../scripts/lib/visual-probe.mjs';

// 探针是一段要送进浏览器的源码,所以判据只能读它的文本 —— 这也正是它被写成 `probeSource()` 的原因。
const source = probeSource();

test('parseColor 认 rgb() 也认 color(srgb ...)', () => {
  assert.ok(source.includes('rgba?'), '经典 rgb() 那条必须还在');
  assert.ok(source.includes('(srgb|srgb-linear)'), '现代 color(srgb …) 必须被认');
});

test('srgb 分量换算到 0–255,和 rgb() 同一个标度', () => {
  assert.ok(source.includes('parts[0] * 255'), '0–1 的分量要乘 255,否则色距永远接近 0');
});

test('只认 srgb 家族 —— display-p3 的分量不是同一个空间', () => {
  const pattern = source.slice(source.indexOf('const modern ='), source.indexOf('const modern =') + 120);
  assert.ok(!pattern.includes('display-p3'), '正则里不该出现 display-p3');
});
