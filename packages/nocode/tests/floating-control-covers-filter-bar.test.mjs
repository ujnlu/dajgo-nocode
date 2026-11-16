// 悬浮控件压住筛选栏 —— D8.5 那一条里 200% 缩放**之外**的另一半。
//
// 缩放那一半已经有了(`zoom-and-contrast-evidence.test.mjs`,判据是 WCAG 1.4.4 的文档级
// 横向滚动)。这个文件补的是同一条评语里没人量过的那一半:一个 `position: fixed` 的悬浮
// 控件盖在页面自己的控件上,于是那个控件点不到。
//
// 判据不是拍的,它就在渲染器里:`app-support.tsx` 第 44 行是
// `<div className="fixed bottom-5 end-5 z-40 …">` —— 反馈入口与使用指南那两个按钮,
// 每一页都画,画在**视口**的右下角而不是文档流里。而 `entity-list-view.tsx` 第 1290 行的
// 筛选栏带着 `data-list-filter-bar="true"`,它在文档流里,长度随筛选项个数增长,换行之后
// 会一直长到页面底部。两个东西谁都不知道对方在哪。
//
// 为什么只判「压住可交互的东西」而不是「压住任何东西」:一个悬浮按钮压在一片留白或者一段
// 正文上是这类控件的**正常样子**(它就是要浮在内容之上),而压住一个 input / button /
// select 就是把那个控件从产品里拿掉了 —— 读者点下去点到的是悬浮控件。这条边界让判据只在
// 「有人因此点不到东西」时说话。
import assert from 'node:assert/strict';
import test from 'node:test';
import { obstructedControls } from '../scripts/lib/visual-score.mjs';
import { scoreApp } from '../scripts/lib/visual-score.mjs';
import { probeSource } from '../scripts/lib/visual-probe.mjs';

const observation = extra => ({
  viewport: { width: 1440, height: 900 },
  document: { scrollWidth: 1440, clientWidth: 1440, scrollHeight: 2000, clientHeight: 900 },
  surface: {},
  ink: { cols: 32, rows: 48, cells: 1536, inked: 900, rowProfile: [], surfaceCols: 32, surfaceInk: 900, surfaceRowProfile: [] },
  typography: [{ px: 24, count: 1 }, { px: 16, count: 9 }, { px: 14, count: 20 }],
  contrast: [], clipped: [], overflowing: [], controls: [],
  records: { count: 6, fieldNodes: 20 }, pageErrors: [],
  ...extra,
});
const view = (viewId, extra) => ({ viewId, viewport: 'desktop', route: `/${viewId}`, viewType: 'List', observation: observation(extra) });
const findings = entry => scoreApp([entry]).findings.filter(f => f.dimension === 'obstruction');

// 一个真实形状:1440×900 的视口,反馈按钮在右下角(`fixed bottom-5 end-5`),
// 筛选栏换行之后长到了视口底部,两者相交。
const FLOATING = { element: 'a[data-floating-contact]', rect: { left: 1200, top: 800, right: 1400, bottom: 860 } };

test('悬浮控件压住筛选栏里的控件时报出来', () => {
  const hits = obstructedControls({
    floating: [FLOATING],
    interactive: [
      { element: 'input[data-list-filter-bar]', rect: { left: 1150, top: 820, right: 1380, bottom: 852 } },
    ],
  });
  assert.equal(hits.length, 1, '两个矩形相交,而被压的是一个能点的东西');
  assert.equal(hits[0].control, 'input[data-list-filter-bar]');
  assert.equal(hits[0].by, 'a[data-floating-contact]');
});

test('压在留白或正文上不报 —— 那是悬浮控件的正常样子', () => {
  assert.deepEqual(
    obstructedControls({ floating: [FLOATING], interactive: [] }),
    [], '页面上没有任何可交互的东西落在它下面,就没有人因此点不到东西');
});

test('不相交不报', () => {
  assert.deepEqual(
    obstructedControls({
      floating: [FLOATING],
      interactive: [{ element: 'button', rect: { left: 40, top: 100, right: 200, bottom: 140 } }],
    }),
    []);
});

test('只碰到边不算压住 —— 亚像素布局会让两个相邻的矩形差一点点', () => {
  assert.deepEqual(
    obstructedControls({
      floating: [FLOATING],
      // 右边缘正好贴着悬浮控件的左边缘。
      interactive: [{ element: 'button', rect: { left: 1000, top: 800, right: 1200, bottom: 860 } }],
    }),
    [], '相邻不是遮挡');
  // 而真的压进去 2px 就要报。
  assert.equal(
    obstructedControls({
      floating: [FLOATING],
      interactive: [{ element: 'button', rect: { left: 1000, top: 800, right: 1202, bottom: 860 } }],
    }).length,
    1);
});

test('悬浮控件自己不算被自己压住', () => {
  assert.deepEqual(
    obstructedControls({ floating: [FLOATING], interactive: [FLOATING] }),
    [], '同一个元素既在悬浮那一份里又在可交互那一份里,它是同一个东西');
});

test('计分:压住筛选栏的控件是一条 major,而量不到时一条都不报', () => {
  assert.equal(
    findings(view('a', {
      obstruction: {
        floating: [FLOATING],
        interactive: [{ element: 'input[data-list-filter-bar]', rect: { left: 1150, top: 820, right: 1380, bottom: 852 } }],
      },
    })).length,
    1);
  assert.equal(findings(view('b', { obstruction: null })).length, 0, '没量到不等于有缺陷');
  assert.equal(findings(view('c', {})).length, 0, '这一版探针没送这一项时保持沉默');
});

// --- 探针那一半:在真页面上采到东西,而且采对 ------------------------------------------
//
// 上面六条钉的是判据(纯几何,矩形自己送进来)。而这道门在真页面上还有一半从来没被钉过:
// 采集那一半。第一次在真浏览器上跑完的实测(冷链仓储产物,1440×900,`/inventory-lots` 与
// `/outbound-orders`)是这样的 ——
//
//   floating 采到一条:`div "使用指南反馈入口"` @ (1218,836)-(1420,880),就是
//   `app-support.tsx:44` 那个 `fixed bottom-5 end-5 z-40` 的 div。采集没问题。
//   而 `obstructedControls` 报出两条:`button "使用指南"` 和 `a "反馈入口"` ——
//   **两条都是那个 div 自己的孩子,两条都是假的**。
//
// 这道门在真页面上唯一会说的一句话,全错。根因在 `interactive` 那一轮的过滤上:它只挡
// `position: fixed` 的元素,而一个 `fixed` 容器里的按钮自己的计算值是 `static`(定位是
// 父级给的)。于是它们进了「被压住的控件」那一份,而它们的矩形当然落在父级矩形里面。
//
// `visual-score.mjs` 那头挡不住:它按 `describe()` 的字符串比对,父与子的描述本来就不一样。
// 所以这条只能在量的时候按 DOM 判 —— 那里有 `node` 句柄,判据那头没有。
const source = probeSource();
const interactivePass = source.slice(source.indexOf('if (floating.length > 0) {'));

test('探针:悬浮块里面的控件不算被这个悬浮块压住', () => {
  // `floating` 那一轮早就有这句(「只留最外面那一层」),`interactive` 这一轮此前没有。
  assert.ok(
    interactivePass.includes('floating.some(item => item.node.contains(element))'),
    '`interactive` 这一轮必须按 DOM 包含关系排掉悬浮块自己的孩子 —— '
    + '它们的 `position` 是 `static`,只判 `!== fixed` 挡不住');
});

test('探针:这条排除排在收集之前,不然它什么都没排掉', () => {
  const guard = interactivePass.indexOf('floating.some(item => item.node.contains(element))');
  const push = interactivePass.indexOf('interactive.push(');
  assert.ok(guard > 0 && push > guard,
    '包含判定要在 `interactive.push` 之前 —— 排在后面等于没排');
});

test('探针:`node` 句柄留在量的那一侧,不跨 evaluate 边界回去', () => {
  // `node` 是 DOM 句柄,不可序列化;它要是被带进返回值,整份观测在返回时会变成 undefined。
  // 上面那条排除靠的正是这个句柄,所以两件事必须同时成立:量的时候有 `node`,返回的时候没有。
  assert.ok(source.includes('floating: floating.map(item => ({ element: item.element, rect: item.rect }))'),
    '返回值里只留 `element` 与 `rect`,`node` 必须被剥掉');
});
