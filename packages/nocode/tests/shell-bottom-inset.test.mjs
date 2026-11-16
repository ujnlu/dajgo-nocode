import assert from 'node:assert/strict';
import { readFile } from 'node:fs/promises';
import test from 'node:test';
import { fileURLToPath } from 'node:url';

const renderApp = fileURLToPath(new URL('../scripts/render-app.mjs', import.meta.url));

// `actor.tsx` 的「账号安全」是 fixed bottom-4 end-4 的浮层:它钉在视口上,内容滚到底也不会
// 让开它。桌面端从前把内容区的底部留白设成 `lg:pb-0`,于是列表最后一行的操作按钮正落在它
// 底下 —— 一个遮住数据表操作列的浮层。留白要在每个断点上都有。
test('the shell reserves bottom inset for the fixed account widget at every breakpoint', async () => {
  const source = await readFile(renderApp, 'utf8');
  const main = source.split('\n').find(line => line.includes('<main className="min-w-0 flex-1'));
  assert.ok(main, '<main> is still rendered by this file');
  assert.ok(!/lg:pb-0/u.test(main), `desktop must not drop the inset: ${main.trim()}`);
  assert.match(main, /pb-20/u, `an inset clearing the fixed widget is required: ${main.trim()}`);
});
