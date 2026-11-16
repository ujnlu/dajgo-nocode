// 「支持浅色/深色主题切换」不是「要暗色主题」：原来全文命中一次 `深色主题` 就把作者声明的浅色
// 调色板整套换成暗色派生（个人财务台：canvas #f3f8f5 → #1a1e1c），而它自己的切换按钮还在。
import test from 'node:test';
import assert from 'node:assert/strict';
import { darkDirective, extractVisualDirectives } from '../../shared/scripts/visual-directives.mjs';

test('a theme toggle sentence is not a dark directive', () => {
  assert.equal(darkDirective('系统需包含登录、仪表盘等功能，并支持浅色/深色主题切换。'), null);
  assert.equal(darkDirective('- **主题切换**：支持浅色/深色模式，切换作用于所有组件。'), null);
  assert.equal(darkDirective('- 夜间模式：点击时钟按钮激活，屏幕变暗，显示暗红色按钮恢复。'), null);
  assert.equal(extractVisualDirectives('暗/亮模式（默认亮）。并支持浅色/深色主题切换。').dark, undefined);
});

test('a genuine dark theme is still a directive', () => {
  assert.equal(darkDirective('- **登录页**：暗色主题、玻璃态UI、顶部标志。'), '暗色主题');
  assert.equal(darkDirective('- **主题规则**：深色主题，CSS变量：--bg:#0a0a12。'), '深色主题');
  assert.equal(darkDirective('选择“Neon Athletic — Dark Mode Impacto”视觉方案。'), 'Dark Mode');
  assert.equal(extractVisualDirectives('设计采用暗色风格，右上角关闭按钮（X）。').dark, true);
});
