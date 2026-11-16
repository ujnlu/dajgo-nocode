import assert from 'node:assert/strict';
import test from 'node:test';
import path from 'node:path';
import { sharedAssetsRoot } from '../scripts/lib/assets.mjs';
import { scratchDir } from './paths.mjs';

// 一个作者写的 `visualSystem` 若编不出来，产品会**悄悄**丢掉整个调色板：
// `create-vite-app.mjs` 把它放在 `try` 里编，而 `catch` 只在 `compile-tokens` 模式下重抛。
// 派生包是 `recommendation-advisory`，于是异常被吞掉，`client/src/business-theme.css` 根本
// 不写，`--business-color-*` 那 50 个变量全部未定义，scaffold 退出 0，每一道门都是绿的。
// 实测就是一个角色名写错（`mono` —— resolver 内部对同一条字体栈的叫法）造成的。
const palette = [
  { token: 'canvas', value: '#1c1410' }, { token: 'surface', value: '#2a1f18' },
  { token: 'text', value: '#f4e9dc' }, { token: 'accent', value: '#c9962c' },
  { token: 'border', value: '#5b4632' },
];
const stack = family => `${family}, ui-sans-serif, system-ui, sans-serif`;

test('the three typography roles the compiler accepts are display / body / utility', async () => {
  const { compileThemeCss } = await import(
    `file://${path.join(await sharedAssetsRoot(), 'scripts/compile-theme.mjs')}`);
  const system = roles => ({
    sourceName: 'test',
    visualSystem: {
      colorTokens: palette,
      typography: roles.map(role => ({ role, family: stack('"Inter"') })),
      density: 'spacious', radius: 'medium',
    },
  });
  const css = compileThemeCss(system(['display', 'body', 'utility']), { locale: 'zh-CN' });
  assert.match(css, /--business-color-accent:\s*#c9962c/u, '编出来的 CSS 必须带上作者写的主色');
  assert.throws(() => compileThemeCss(system(['display', 'body', 'mono']), { locale: 'zh-CN' }),
    /Invalid visual typography: mono/u);
});

// 而 `derive` 要在载荷还改得动的时候把它拦下来 —— 这条判据存在的全部理由。
test('derive refuses an uncompilable visualSystem instead of losing the theme', async () => {
  const { derivePrecheck } = await import('../scripts/derive-precheck.mjs');
  const payload = name => JSON.stringify({
    name: 'Test', entities: [{ name: 'Thing', label: '东西', fields: [{ name: 'title', label: '标题', type: 'text' }] }],
    visualSystem: {
      colorTokens: palette,
      typography: [{ role: 'display', family: stack('"Inter"') }, { role: 'body', family: stack('"Inter"') },
        { role: name, family: stack('"Inter"') }],
      density: 'spacious', radius: 'medium',
    },
  });
  // 真的给一个 root：这条判据是接在 `derivePrecheck` 里的，测它就要连着接线一起测。
  const root = await scratchDir('nocode-visual-system-');
  const bad = await derivePrecheck(root, payload('mono'));
  const hit = (bad?.findings ?? bad ?? []).find(f => f?.code === 'NOCODE_VISUAL_SYSTEM_UNCOMPILABLE');
  assert.ok(hit, '编不出来的 visualSystem 必须在 derive 就报出来');
  assert.equal(hit.severity, 'error');
  assert.match(hit.detail, /Invalid visual typography: mono/u, '要把编译器自己的原话带出来');

  const good = await derivePrecheck(root, payload('utility'));
  assert.equal((good?.findings ?? good ?? []).some(f => f?.code === 'NOCODE_VISUAL_SYSTEM_UNCOMPILABLE'), false);
});
