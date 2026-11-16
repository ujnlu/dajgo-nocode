// 声明了默认角色的落地页，`/` 就不该再画那张合成的首页。
//
// 合成首页（`ToCLandingView` + `LANDING_VIEW`）是给「没人说过首页是哪一页」的产品准备的。
// `roleLandingViews` 不会被合成——derive 不写、包也不写，它只可能来自载荷，所以 `defaultRole`
// 底下的那个值永远是作者在回答同一个问题。两者同时成立时，旧代码画合成页、把声明的那一页
// 留在一个访客拿不到的地址上。实测（餐厅官网，`home` 是手写落地页）：载荷同时写了
// `roleLandingViews.visitor = "home"` 和 `route: "/"`，两者都进了契约，`/` 仍旧是合成页。
import assert from 'node:assert/strict';
import test from 'node:test';
import { synthesizesLanding } from '../scripts/render-app.mjs';

const views = [{ id: 'home', path: '/home' }, { id: 'galeria', path: '/galeria' }];

test('默认角色的落地页被声明时不再合成首页', () => {
  assert.equal(
    synthesizesLanding({ defaultRole: 'visitor', roleLandingViews: { visitor: 'home' }, views }, 'toc'),
    false,
  );
});

test('没有声明时行为一个字不变 —— 语料里绝大多数产品走这条', () => {
  assert.equal(synthesizesLanding({ defaultRole: 'visitor', views }, 'toc'), true);
  // 空对象、别的角色声明了但默认角色没有：都还是合成。
  assert.equal(synthesizesLanding({ defaultRole: 'visitor', roleLandingViews: {}, views }, 'toc'), true);
  assert.equal(
    synthesizesLanding({ defaultRole: 'visitor', roleLandingViews: { editor: 'galeria' }, views }, 'toc'),
    true,
  );
});

test('声明指向一个不存在的 View 时仍然合成 —— 重定向不能指向没有的路由', () => {
  assert.equal(
    synthesizesLanding({ defaultRole: 'visitor', roleLandingViews: { visitor: 'nope' }, views }, 'toc'),
    true,
  );
});

test('ToB 从来不合成首页，这条改动碰不到它', () => {
  assert.equal(
    synthesizesLanding({ defaultRole: 'staff', roleLandingViews: { staff: 'home' }, views }, 'tob'),
    false,
  );
  assert.equal(synthesizesLanding({ defaultRole: 'staff', views }, 'tob'), false);
});

test('Dashboard 型前门仍旧压过一切 —— `landingSurfaceId` 的老规则没被绕过', () => {
  const dashboard = [{ id: 'painel', path: '/painel' }, ...views];
  // kinds 说它是 Dashboard 且没有 metrics：`landingSurfaceId` 返回它，于是不合成，
  // 和有没有 roleLandingViews 无关。
  assert.equal(
    synthesizesLanding({ defaultRole: 'visitor', views: dashboard }, 'toc', {}, { painel: 'Dashboard' }),
    false,
  );
});
