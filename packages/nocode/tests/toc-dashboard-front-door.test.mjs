// 声明了 metrics 的 Dashboard 当了 toc 产品的前门，于是它被画成了落地页。
//
// 一份家庭记账 PRD 的 §5 逐条点名了首页要哪几个数字（本月总支出、剩余月度预算、上传收据
// 总数、支出笔数、日均支出、家庭成员），载荷把它们写成了六条 `metrics`，而 `/dashboard`
// 渲染出来的是 hero、立即开始和一条人物图带。六个数字一个都没画：`MetricTiles` 只从
// `DashboardView` 走得到，而 `verify` 的 `dashboardFigures` 读的是契约不是页面，于是它数出
// 六条声明、判绿，页面上零个数字。验收评审第一条就是这个，系统状态可见性 1/4。
//
// 两条断言，缺一不可：声明了数字的前门要留住自己的 Dashboard，以及 `LANDING_VIEW_ID` 与
// `synthesizeLanding` 是同一个判断的两半 —— 它们此前各算各的（一个不带 `kinds`，一个带），
// 而 `frontDoorView` 头上的注释说的正是这两者不可能不一致。
import assert from 'node:assert/strict';
import test from 'node:test';

import { appTsx, landingSurfaceId } from '../scripts/render-app.mjs';

const METRICS = [
  { id: 'monthly-spend', label: '本月总支出', entity: 'Expense', field: 'amount', aggregate: 'sum' },
  { id: 'remaining-budget', label: '剩余月度预算', entity: 'Budget', field: 'remainingAmount', aggregate: 'sum' },
];

const KINDS = { dashboard: 'Dashboard', expenses: 'List', budgets: 'List' };

function contractWith(dashboard) {
  return {
    defaultRole: 'owner',
    views: [
      { id: 'dashboard', path: '/dashboard', title: '家庭仪表盘', ...dashboard },
      { id: 'expenses', path: '/expenses', title: '费用管理' },
      { id: 'budgets', path: '/budgets', title: '预算管理' },
    ],
    navigation: [
      { label: '家庭仪表盘', view: 'dashboard' },
      { label: '费用管理', view: 'expenses' },
      { label: '预算管理', view: 'budgets' },
    ],
  };
}

// `appTsx` 合成落地页时才会写出 `<Route path="/"><ToCLandingView …>`；否则 `/` 是重定向。
// `/` is the `Home` wrapper now (landing for the visitor, a redirect for signed-in roles),
// and the wrapper is what renders `ToCLandingView` -- both halves have to be there.
const synthesized = app => /<Route path="\/"><Home \/><\/Route>/u.test(app)
  && /function Home\(\)[\s\S]*?<ToCLandingView view=\{LANDING_VIEW\} \/>/u.test(app);

test('一个自己点名了数字的前门 Dashboard 不会被落地页顶掉', () => {
  const contract = contractWith({ metrics: METRICS });
  assert.equal(
    landingSurfaceId(contract, 'toc', {}, KINDS), null,
    '声明了 metrics 的 Dashboard 不是任何产品的橱窗，不该被 ViewRenderer 画成 ToCLandingView',
  );
  const app = appTsx(contract, 'toc', {}, false, KINDS);
  assert.ok(synthesized(app), '橱窗改为在 / 合成，产品仍然有落地页');
  assert.match(app, /<Route path="\/dashboard" component=\{[A-Za-z]+\} \/>/u,
    '仪表盘仍然是一条自己的路由，六张数字瓦片画在它上面');
});

test('不声明数字的前门 Dashboard 维持原样，是这条分支本来要服务的形状', () => {
  const contract = contractWith({});
  assert.equal(landingSurfaceId(contract, 'toc', {}, KINDS), 'dashboard');
  assert.ok(!synthesized(appTsx(contract, 'toc', {}, false, KINDS)),
    '这一种不合成第二个落地页——前门自己就是');
});

test('ToB 的仪表盘永远不是落地页，声不声明数字都一样', () => {
  for (const dashboard of [{ metrics: METRICS }, {}]) {
    assert.equal(landingSurfaceId(contractWith(dashboard), 'tob', {}, KINDS), null);
  }
});

test('落地页在 toc 产品里只有一个，且两处判断读的是同一个答案', () => {
  // 语料里 198 个 toc 包的前门都不是 Dashboard（`landingSurfaceId` 上方有测量），所以这一条
  // 覆盖的是出厂形状：前门是 List，落地页合成在 / 上。
  const shipped = {
    defaultRole: 'visitor',
    views: [
      { id: 'catalogue', path: '/catalogue', title: '作品' },
      { id: 'dashboard', path: '/dashboard', title: '运营总览', metrics: METRICS },
    ],
    navigation: [{ label: '作品', view: 'catalogue' }, { label: '运营总览', view: 'dashboard' }],
  };
  const kinds = { catalogue: 'List', dashboard: 'Dashboard' };
  assert.equal(landingSurfaceId(shipped, 'toc', {}, kinds), null,
    '前门不是 Dashboard，就没有哪个契约 View 该被画成落地页');
  assert.ok(synthesized(appTsx(shipped, 'toc', {}, false, kinds)));

  // 互补性本身：合成落地页 ⇔ 没有契约 View 承担落地页。两处此前各算各的，一个带 `kinds`
  // 一个不带，于是「合成了一个落地页」和「registry 指着另一个 View 画落地页」可以同时为真。
  for (const [label, contract, kindMap] of [
    ['前门 Dashboard 带数字', contractWith({ metrics: METRICS }), KINDS],
    ['前门 Dashboard 无数字', contractWith({}), KINDS],
    ['前门是 List', shipped, kinds],
  ]) {
    const surface = landingSurfaceId(contract, 'toc', {}, kindMap);
    assert.equal(
      synthesized(appTsx(contract, 'toc', {}, false, kindMap)), surface === null,
      `${label}：合成落地页与 LANDING_VIEW_ID 必须互补`,
    );
  }
});
