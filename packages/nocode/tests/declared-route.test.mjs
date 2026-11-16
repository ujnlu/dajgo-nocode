// 作者声明的路由与寻址列:`route` / `path` / `routeParam`,量的是**行为**而不是快照。
//
// ## 这些断言护的是什么
//
// R18 Lane B 把带参详情路由从 0 条做到 1 条,但地址是 `/entity1-detail/:record`,而请求要的
// 是 `/memorial/joao-batista-da-silva`。根因量出来是同一个形状的第四次:
//
//   `open-shell.mjs` 从路由存在的那天起就读 `view.route ?? view.path`;
//   `render-app.mjs` 给每个 Detail 视图同时发 `/<path>` 和 `/<path>/:record`,连 wouter
//   `<Switch>` 的遮蔽顺序都处理了,注释里逐字引着这份 PRD 当作它存在的理由;
//   而作者唯一的规格 `payload-help.mjs` 上写着「`id` is the route path this View is
//   addressed by」—— 平铺直叙,一个 "unless" 都没有。
//
// 于是能力在,入口不在。量到的数字:**417 个出厂包、4970 个视图里,写 `path` 或 `route` 的
// 有 0 个**。一个文档上到不了的键和一个不存在的键,从作者坐的位置看是同一个键。
//
// `routeParam` 是另一半,而它连运行时都没有:参数恒名 `:record`,详情页把这一段先比 id、
// 再拿去和**每一个**字符串字段的值比。那次扫描是 `/memorial/joao-batista-da-silva` 在没有
// 这个键时也能解析的原因,也是它必须被替掉的原因 —— 一个实体的墓穴编号先装着这段串,地址就
// 打开另一条记录,而页面上一个字都不会说。
//
// 所以这个文件钉三件事:
//   1. 作者写 `route`/`path` 时真的得到那两条路由(实跑渲染器,不读代码推断);
//   2. 作者写 `routeParam` 时路由变 `/<path>/:<列名>`,不唯一的列被**拒绝**而不是被修;
//   3. **作者什么都不写时,产物与今天逐字节一致**。第三条是不弄坏存量的唯一证据。
import assert from 'node:assert/strict';
import test from 'node:test';
import { pathToFileURL } from 'node:url';

import { appTsx, computeCanonicalKinds } from '../scripts/render-app.mjs';
import { recordHref } from '../template-fragment/structures/public-collections.ts';
import { forgeFile } from './paths.mjs';

// 和 `keyed-detail-route.test.mjs` 同一个理由:从装好的技能里取,不按开发检出的相对路径找。
const { viewRoutePaths, viewRouteParams, fieldIsUniqueByDeclaration } = await import(
  pathToFileURL(await forgeFile('scripts', 'lib', 'contract-commands.mjs')));

const DECEASED = {
  name: 'Deceased',
  label: '逝者',
  primaryField: 'slug',
  fields: [
    { name: 'fullName', label: '全名', type: 'text' },
    { name: 'slug', label: 'Slug', type: 'text' },
    { name: 'graveNo', label: '墓穴编号', type: 'text' },
  ],
};

/** `primaryField` 落在 `fullName` 上的同一个实体 —— `slug` 于是不唯一。 */
const DECEASED_NAMED = { ...DECEASED, primaryField: 'fullName' };

/**
 * payload 的 `views[]` → `App.tsx` 里 `<Route path=…>` 那几行,走真的投影 + 真的渲染器。
 *
 * 投影这一段照 `open-shell.mjs` 的 `projectContract` 写:它是唯一造 `path` 的地方,
 * 而这个测试要量的正是「作者写的东西有没有活着走到 `path` 和 `routeParam` 上」。
 */
function routesFor(views, entities = [DECEASED], audience = 'toc') {
  const paths = viewRoutePaths(views).paths;
  const params = viewRouteParams(views, entities).params;
  const contract = {
    name: 'Fixture',
    defaultRole: 'admin',
    roles: [{ id: 'admin', label: '管理员' }],
    entities,
    views: views.map(({ routeParam: _declared, ...view }) => ({
      // `routeParam` 在这里被**摘掉**再由 `viewRouteParams` 的答案重新装上,不是顺手:
      // `projectContract` 是逐键重建视图的(不是 `{...view}`),所以一个被拒的 `routeParam`
      // 根本到不了契约。这个 helper 必须照着那个形状写,否则「被拒之后退回 :record」这条断言
      // 会因为原始键从 spread 漏过去而假绿 —— 第一版就是这么假绿的。
      ...view,
      archetype: view.type ?? 'EntityList',
      path: paths.get(view.id) ?? `/${view.id}`,
      ...(params.has(view.id) ? { routeParam: params.get(view.id) } : {}),
    })),
    navigation: views.map(view => ({ label: view.title, view: view.id })),
  };
  const source = appTsx(contract, audience, {}, false, computeCanonicalKinds(contract), null);
  return source.split('\n').filter(line => line.includes('<Route path='));
}

const LIST = { id: 'deceased-list', type: 'EntityList', title: '逝者列表页', entity: 'Deceased' };
const detail = extra => ({
  id: 'deceased-detail', type: 'EntityDetail', title: '个人纪念馆页', entity: 'Deceased', ...extra,
});

// ── (1) `route` / `path` 是可声明的 ────────────────────────────────────────────

test('作者写 `route: "/memorial"` 就得到 /memorial 与 /memorial/:record 两条路由', () => {
  const routes = routesFor([LIST, detail({ route: '/memorial' })]);
  assert.ok(routes.some(line => line.includes('path="/memorial"')),
    `字面路由必须是作者写的那一个，实测：\n${routes.join('\n')}`);
  assert.ok(routes.some(line => line.includes('path="/memorial/:record"')),
    `带参路由必须挂在作者写的地址下，实测：\n${routes.join('\n')}`);
  // 而且不许**同时**留着 `/deceased-detail` —— 一页两个地址是两个入口,分享出去的链接会分叉。
  assert.ok(!routes.some(line => line.includes('path="/deceased-detail"')),
    `声明了 route 之后不该再有 /<id> 那条，实测：\n${routes.join('\n')}`);
});

test('`path` 与 `route` 是同一个键,不是两个', () => {
  const byRoute = routesFor([LIST, detail({ route: '/memorial' })]);
  const byPath = routesFor([LIST, detail({ path: '/memorial' })]);
  assert.deepEqual(byPath, byRoute,
    '`viewRoutePaths` 读 `route ?? path`；两种拼法必须给出逐行相同的路由表');
});

test('带参路由排在全部字面路由之后 —— wouter `<Switch>` 的遮蔽顺序', () => {
  // `/memorial/:record` 排在 `/memorial-photos` 前面时,后者不会 404,而是把 `record` 绑成
  // 一个不存在的记录并渲染 not-found —— 一个看起来像内容缺失、其实是路由表写错的失败。
  const routes = routesFor([
    LIST,
    detail({ route: '/memorial' }),
    { id: 'memorial-photos', type: 'EntityList', title: '照片管理页', entity: 'Deceased', route: '/memorial-photos' },
  ]);
  const keyedAt = routes.findIndex(line => line.includes('/:record'));
  const lastLiteral = routes.reduce((at, line, index) => (line.includes('/:') ? at : index), -1);
  assert.ok(keyedAt > lastLiteral,
    `带参路由必须全部排在字面路由之后，实测：\n${routes.join('\n')}`);
});

// ── (2) `routeParam` 让「按外部键寻址」可声明 ──────────────────────────────────

test('作者写 `routeParam: "slug"` 就得到 /memorial/:slug', () => {
  const routes = routesFor([LIST, detail({ route: '/memorial', routeParam: 'slug' })]);
  assert.ok(routes.some(line => line.includes('path="/memorial/:slug"')),
    `参数必须叫作者写的那个名字，实测：\n${routes.join('\n')}`);
  assert.ok(!routes.some(line => line.includes('/:record')),
    `声明了 routeParam 之后不该再出现 :record，实测：\n${routes.join('\n')}`);
});

test('`routeParam` 可以写字段的 label,落地成字段的 name', () => {
  const { params, refused } = viewRouteParams([detail({ routeParam: 'Slug' })], [DECEASED]);
  assert.equal(refused.length, 0, JSON.stringify(refused));
  assert.equal(params.get('deceased-detail'), 'slug',
    'label 认得出来，但路由段用的必须是 name —— 记录对象上的键是 name');
});

test('不唯一的列被拒绝:两条记录共用一个 slug 会让详情页静默只显第一条', () => {
  const { params, refused } = viewRouteParams(
    [detail({ route: '/memorial', routeParam: 'slug' })], [DECEASED_NAMED],
  );
  assert.equal(params.size, 0, '未声明唯一的列不许成为地址');
  assert.equal(refused.length, 1);
  assert.equal(refused[0].id, 'deceased-detail');
  assert.match(refused[0].why, /primaryField/u,
    `拒绝理由必须点名作者该改的那个键，实测：${refused[0].why}`);
  // 而且**拒绝之后行为回落到今天**,不是报错停机:产品还能跑,只是地址不是请求要的那个。
  const routes = routesFor([LIST, detail({ route: '/memorial', routeParam: 'slug' })], [DECEASED_NAMED]);
  assert.ok(routes.some(line => line.includes('path="/memorial/:record"')),
    `被拒之后必须退回 :record，实测：\n${routes.join('\n')}`);
});

test('`primaryFieldRepeats` 把 primaryField 的唯一性收回,于是也不能当地址', () => {
  assert.equal(fieldIsUniqueByDeclaration(DECEASED, 'slug'), true);
  assert.equal(fieldIsUniqueByDeclaration({ ...DECEASED, primaryFieldRepeats: true }, 'slug'), false);
  const { refused } = viewRouteParams(
    [detail({ routeParam: 'slug' })], [{ ...DECEASED, primaryFieldRepeats: true }],
  );
  assert.equal(refused.length, 1, '一个业务上允许重复的列不是身份，也就不能是地址');
  assert.match(refused[0].why, /primaryFieldRepeats/u, refused[0].why);
});

test('`routeParam` 只在单记录面上成立', () => {
  const { refused } = viewRouteParams([{ ...LIST, routeParam: 'slug' }], [DECEASED]);
  assert.equal(refused.length, 1, '一张表没有「某一条」可言，给它一个寻址列是无意义的');
  assert.match(refused[0].why, /EntityList/u, refused[0].why);
});

test('`routeParam` 指向实体没声明的列时被拒,并把实体真有的列列出来', () => {
  const { refused } = viewRouteParams([detail({ routeParam: 'permalink' })], [DECEASED]);
  assert.equal(refused.length, 1);
  assert.match(refused[0].why, /fullName/u,
    `拒绝理由要告诉作者这个实体上有什么，实测：${refused[0].why}`);
});

test('产物里的链接和路由表说同一件事 —— `recordHref` 用声明的那一列', () => {
  const row = { id: 'uuid-1', slug: 'joao-batista-da-silva', code: 'A-77' };
  assert.equal(recordHref('/memorial', row, 'slug'), '/memorial/joao-batista-da-silva');
  // 声明了 `code` 时链接必须跟着变。跟不变的那一版会写出 `/thing/<slug>`,而路由是
  // `/thing/:code`,详情页拿这段去比 `code` 比不着,于是在产品**自己写的**链接上渲染 404。
  assert.equal(recordHref('/memorial', row, 'code'), '/memorial/A-77');
  // 声明的那一列在这条记录上是空的 → 回落,不生成一条 `/memorial/` 的断链。
  assert.equal(recordHref('/memorial', { id: 'uuid-2', slug: '' }, 'slug'), '/memorial/uuid-2');
});

// ── (3) 作者不写时逐字节不变 ──────────────────────────────────────────────────
//
// 这一组是上面两组的代价上限。`route` 和 `routeParam` 都是**新键**,而这条流水线上每一个
// 出厂包和每一份既有 payload 都没写过它们(量过:417 包 4970 个视图里 0 个写 `path`/`route`)。
// 所以「不写时行为不变」不是一句保证,是这次改动对整个存量的全部承诺,它必须是可执行的。

test('不写 route 时路由仍是 /<id>,带参路由仍是 :record', () => {
  const routes = routesFor([LIST, detail({})]);
  // 产品级的两页(系统设置、接受邀请)和落地页一样不是契约视图,排除在这条逐字断言之外 ——
  // 它钉的是「作者不写 route 时,**视图**路由一个字节不变」。
  assert.deepEqual(routes.filter(line => !line.includes('ToCLanding') && !line.includes('<Home />')
    && !line.includes('AdminSettingsPage') && !line.includes('AcceptInvitePage')), [
    '      <Route path="/deceased-list" component={DeceasedListView} />',
    '      <Route path="/deceased-detail" component={DeceasedDetailView} />',
    '      <Route path="/deceased-detail/:record" component={DeceasedDetailView} />',
  ], '这三行是 R18 Lane B 交付的样子，一个字节都不许动');
});

test('不写 routeParam 时投影上根本没有这个键', () => {
  const { params, refused } = viewRouteParams([LIST, detail({})], [DECEASED]);
  assert.equal(params.size, 0);
  assert.equal(refused.length, 0, '没声明不是错误，不该产生任何告警');
  // `null` 不是「没写」的第二种拼法:`suggestedView` 给的空位就是 `routeParam: null`,
  // 而一个照抄了空位却没填的作者拿到的必须是今天的行为,不是一条告警。
  const asNull = viewRouteParams([detail({ routeParam: null })], [DECEASED]);
  assert.equal(asNull.params.size, 0);
  assert.equal(asNull.refused.length, 0, '`routeParam: null` 就是没写');
});

test('不写 routeParam 时 `recordHref` 仍是 slug-then-id', () => {
  assert.equal(recordHref('/memorial', { id: '42', slug: 'joao-silva' }), '/memorial/joao-silva');
  assert.equal(recordHref('/memorial', { id: '42' }), '/memorial/42');
  assert.equal(recordHref('/memorial/', { id: 'a/b' }), '/memorial/a%2Fb');
});

test('`routeParam` 不是合法路由段时退回 :record,而不是拼出一条坏路由', () => {
  // 拒绝层已经挡住了实体没声明的列,这一层挡的是「声明层被绕过」时渲染器自己的下限:
  // 那个串最终落进生成的 `path="…"` 里,一个 `/` 或 `:` 会把路由悄悄改成另一条。
  const contract = {
    name: 'Fixture',
    defaultRole: 'admin',
    roles: [{ id: 'admin', label: '管理员' }],
    entities: [DECEASED],
    views: [{
      ...detail({}), archetype: 'EntityDetail', path: '/memorial', routeParam: 'a/b:c',
    }],
    navigation: [{ label: '个人纪念馆页', view: 'deceased-detail' }],
  };
  const source = appTsx(contract, 'toc', {}, false, computeCanonicalKinds(contract), null);
  const routes = source.split('\n').filter(line => line.includes('<Route path='));
  assert.ok(routes.some(line => line.includes('path="/memorial/:record"')),
    `非法参数名必须退回 :record，实测：\n${routes.join('\n')}`);
  assert.ok(!routes.some(line => line.includes('a/b:c')), routes.join('\n'));
});
