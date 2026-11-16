// 手写页面也拿得到产品自己的确认对话框。
//
// `ConfirmHost` 挂在 `ViewRenderer` 里,所以一个按 `references/changing-generated-code.md`
// 手写的页面 —— 页面自己返回 `<ViewRoot>`,不经过 `ViewRenderer` —— 从前拿不到宿主,它的每
// 一次确认都退回成 `window.confirm`。那不只是难看:浏览器 QA 按 `[data-confirm-accept]` 找
// 确认按钮(`browser-qa-collector.mjs` 的 `settleConfirmation`),原生对话框没有那个标记,
// 而 Playwright 默认把没人接的 `confirm()` 判成「取消」——于是一次被确认拦住的删除,读起来
// 和「按了没反应」一模一样。实测:一个手写的录入页,处理按钮点下去静静地什么都没做。
//
// 断的是机制,不是它某一次的输出:退回 `window.confirm` 的条件、排队与挂载的先后、以及宿主
// 挂上之后要重画一次。少任何一条,第一句确认就会丢。
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { fileURLToPath } from 'node:url';
import test from 'node:test';

const source = readFileSync(
  fileURLToPath(new URL('../template-fragment/structures/confirm.tsx', import.meta.url)), 'utf8');

test('requestConfirm 只在没有 document 的地方退回原生对话框', () => {
  const guard = source.match(/if \(hosts\.length === 0 && ([^)]*)\) \{\s*\n\s*return Promise\.resolve\([^\n]*window\.confirm/u);
  assert.ok(guard, '找不到那道退回原生对话框的判断;它的条件正是这条测试要钉住的东西');
  assert.match(guard[1], /typeof document === 'undefined'/u,
    '有 document 的时候不该退回 window.confirm —— 宿主是可以自己挂的');
});

test('没有宿主时自己挂一个,并且先排队后挂载', () => {
  assert.match(source, /function ensureHost\(\)/u, '缺少按需挂载宿主的那段');
  assert.match(source, /createRoot/u, '按需挂载要真的建一个 React 根');
  assert.match(source, /import \{ createRoot \} from 'react-dom\/client'/u);
  const body = source.slice(source.indexOf('export function requestConfirm'));
  const queued = body.indexOf('queue.push(');
  const mounted = body.indexOf('ensureHost()');
  assert.ok(queued > 0 && mounted > 0, 'requestConfirm 里既要排队也要挂宿主');
  assert.ok(queued < mounted,
    '反过来会丢掉第一句:宿主挂上时队列还是空的,而挂载之后没有第二次 emit');
});

test('宿主挂上时,如果队列里已经有一句,重画一次', () => {
  const effect = source.slice(source.indexOf('hosts.push(id)'), source.indexOf('return () =>'));
  assert.match(effect, /if \(queue\.length > 0\) listener\(\);/u,
    '排队发生在挂载之前,那次 emit 打在空的监听集合上;宿主要自己补这一次重画');
});
