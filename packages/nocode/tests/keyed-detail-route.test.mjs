// 按外部键寻址的详情路由:从一句 PRD 一路跑到 `App.tsx` 里的 `<Route>`,run 而不是 read。
//
// ## 这些断言护的是什么
//
// R17 实测 light-web-b-plus-c-03(扭码 → 逝者纪念页 → 献花点烛的公共纪念馆):
//
//   `App.tsx` 的 11 条路由**全是** `/entityN-list`,带参路由 **0** 条
//   `/memorial/joao-batista-da-silva` 的正文与 `/zzz-nope` **逐字节同长 398 字节**、
//   `has404: true`、`recordIds: 0`
//
// 而渲染端**一直是就绪的**:`render-app.mjs` 的 `paramRoutes` 逐字引用了这份 PRD 的
// 「每个逝者一个独立 URL，形如 `/memorial/joao-batista-da-silva`」当作它存在的理由,给每个
// Detail 视图同时发 `/<path>` 与 `/<path>/:record` 两条路由,还专门处理了 wouter `<Switch>`
// 的遮蔽顺序。那段代码在散文路径上**一次都没运行过** —— 因为 `RAW_TYPE` 里没有 `Detail`
// 这一行,`rawViewType('Detail')` 返回 `null`,于是没有任何一个视图带着 `EntityDetail` 到达
// 渲染器。声明端漏一个键,消费端整条能力永久沉默:和 R16 的 `compileField` 白名单逐键抄却漏了
// `lookupField`(commit `02eeffa8`,那一列永久显 `—`)是同一个形状,第三次。
//
// 所以这里断言的是**行为**:喂一段 PRD 文本进去,量产物里带参路由的**条数**和它们的**路径**。
// 快照会在下一次改 id 生成规则时假绿,注释会被绕过,`<Route path="…/:record">` 的存在不会。
import assert from 'node:assert/strict';
import test from 'node:test';
import { writeFile, mkdir, readFile } from 'node:fs/promises';
import path from 'node:path';
import { pathToFileURL } from 'node:url';

import { prdProsePages } from '../scripts/prd-pages.mjs';
import { rawViewType } from '../scripts/prd-payload.mjs';
import { surfaceKindsNamed } from '../scripts/surface-kind.mjs';
import { pageSurfaces } from '../scripts/prd-draft.mjs';
import { appTsx, computeCanonicalKinds } from '../scripts/render-app.mjs';
import { forgeFile, scratchDir } from './paths.mjs';

// `viewRoutePaths` 从装好的技能里取,不按开发检出的相对路径找 —— 那条路径在装好的包里解析不到。
const { viewRoutePaths } = await import(
  pathToFileURL(await forgeFile('scripts', 'lib', 'contract-commands.mjs')));

// 这份 PRD 的形状:§7 一个「每个 X 一个独立 URL」的公共详情页,它底下缩进的第一个子页绑得到
// 实体;外加一个普通列表页当对照。逐字节取自 light-web-b-plus-c-03 的 §7 L87 与 L53-L59。
const MEMORIAL = `# 某纪念馆

## 3. 核心对象
- **逝者**：系统的核心实体，字段包括全名、主照片、出生日期、墓穴编号。
- **评论**：字段包括提交者姓名、城市、内容。

## 7. 页面与信息架构
- 首页
- 个人纪念馆页（公共，每个逝者一个独立 URL）
- 评论管理页

## 5. 功能模块
- 个人纪念馆页：
  - 逝者信息：主照片、全名、出生/去世日期、家庭留言、记忆文本。
  - 分享：WhatsApp、Facebook、复制链接按钮。
- 评论管理：删除不当评论。
`;

// 用 §7 的标题说「详情」而不是说「独立 URL」的那一份 —— 另一条读法,同一个终点。
// 逐字节取自 frappe-complex-03 的 §7 L52。
const SALES = `# 某销售系统

## 3. 核心对象
- **销售**：字段包括客户、成交价、日期。

## 7. 页面与信息架构
- 销售列表页（含销售区域）
- 销售详情页：显示单笔销售的全部信息。
`;

/** 一段 PRD → `contract.views`,走 `pageSurfaces` 这条真路径。 */
function viewsFor(text, entities) {
  return pageSurfaces(text, entities, [], { admin: { access: '*' } }, 'toc');
}

/** `contract.views` → `App.tsx` 里 `<Route path=…>` 那几行,走真的渲染器。 */
function routesFor(views, entities, audience = 'toc') {
  const paths = viewRoutePaths(views).paths;
  const contract = {
    name: 'Fixture',
    defaultRole: 'admin',
    roles: [{ id: 'admin', label: '管理员' }],
    entities,
    views: views.map(view => ({
      ...view,
      archetype: view.type ?? 'EntityList',
      path: paths.get(view.id) ?? `/${view.id}`,
    })),
    navigation: views.map(view => ({ label: view.title, view: view.id })),
  };
  const source = appTsx(contract, audience, {}, false, computeCanonicalKinds(contract), null);
  return source.split('\n').filter(line => line.includes('<Route path='));
}

const ENTITIES = [
  {
    name: 'Entity1',
    label: '逝者',
    fields: [
      { name: 'field1', label: '全名', type: 'text' },
      { name: 'photo', label: '主照片', type: 'image' },
      { name: 'field3', label: '出生日期', type: 'date' },
      { name: 'field4', label: '墓穴编号', type: 'text' },
    ],
  },
  {
    name: 'Comment',
    label: '评论',
    fields: [
      { name: 'field1', label: '提交者姓名', type: 'text' },
      { name: 'field2', label: '城市', type: 'text' },
      { name: 'field3', label: '内容', type: 'text' },
    ],
  },
];

test('一句「每个 X 一个独立 URL」长出一条带参详情路由', () => {
  const { views } = viewsFor(MEMORIAL, ENTITIES);
  const detail = views.filter(view => view.type === 'EntityDetail');
  assert.equal(detail.length, 1,
    '§7 点名的公共详情页必须落地成一个 EntityDetail 视图，而不是第 12 张一样的表');
  assert.equal(detail[0].title, '个人纪念馆页');
  assert.equal(detail[0].entity, 'Entity1',
    '这一页的主语由它缩进的第一个子页「逝者信息」说出来，PRD 别处没说');

  const routes = routesFor(views, ENTITIES);
  const keyed = routes.filter(line => line.includes('/:record'));
  assert.equal(keyed.length, 1,
    `带参路由必须恰好一条，实测 ${keyed.length} 条：\n${routes.join('\n')}`);
  assert.match(keyed[0], /path="\/entity1-detail\/:record"/u,
    '带参路由挂在详情视图自己的地址上');

  // 列表页不许长出第二个地址:一张表没有「某一条」可言,给它加参数就是给一页造两个入口。
  for (const line of routes) {
    if (!line.includes('/:record')) continue;
    assert.ok(!/-list\//u.test(line), `列表页不该有带参路由：${line}`);
  }
});

test('详情页拿到自己的地址，而不是一个读起来像第二张表的 `-list-2`', () => {
  const { views } = viewsFor(MEMORIAL, ENTITIES);
  const detail = views.find(view => view.type === 'EntityDetail');
  // id 就是路由:`viewRoutePaths` 对没写 `route` 的视图答 `/<id>`,渲染器原样写进
  // `<Route path=…>`。所以 `entity1-list-2` 这个 id 会发一条 `/entity1-list-2`,
  // 一个访客读到的是「第二张逝者表」,而它其实是纪念馆页。
  assert.equal(detail.id, 'entity1-detail');
  assert.ok(!detail.id.includes('-list'), `详情页的 id 不该带 -list：${detail.id}`);

  const routes = routesFor(views, ENTITIES);
  assert.ok(routes.some(line => line.includes('path="/entity1-detail"')),
    '详情页自己那一条字面路由也要在');
});

test('详情页与列表页各占一条路由，互不顶替', () => {
  const { views } = viewsFor(MEMORIAL, ENTITIES);
  // 同一个实体的两种读法。`chosen` 是按 (entity, kind) 去重的,加进 `Detail` 之前
  // 「个人纪念馆页」和「逝者信息」是同一个签名,后者会被当成 `repeated` 丢掉。
  const onEntity1 = views.filter(view => view.entity === 'Entity1');
  assert.ok(onEntity1.length >= 2,
    `逝者要同时有列表和详情两个面，实测 ${onEntity1.length} 个：`
    + JSON.stringify(onEntity1.map(v => `${v.id}:${v.type ?? 'EntityList'}`)));
  assert.ok(onEntity1.some(view => view.type === 'EntityDetail'));
  // 另一面是**集合**面 —— 具体是表还是画廊由 `prdViewKind` 按字段类型决定(逝者带 `image`
  // 字段,所以这里落到 GalleryView),这次改动不许动那个判断。要钉的是「集合面还在」。
  assert.ok(onEntity1.some(view => view.type !== 'EntityDetail'),
    `逝者的集合面不能被详情页顶掉：${JSON.stringify(onEntity1.map(v => v.type ?? 'EntityList'))}`);
});

test('标题里写着「详情」的页面也走到同一条带参路由', () => {
  const entities = [{
    name: 'Entity4',
    label: '销售',
    fields: [
      { name: 'field1', label: '客户', type: 'text' },
      { name: 'field2', label: '成交价', type: 'number' },
      { name: 'field3', label: '日期', type: 'date' },
    ],
  }];
  const { views } = viewsFor(SALES, entities);
  const detail = views.filter(view => view.type === 'EntityDetail');
  assert.equal(detail.length, 1, JSON.stringify(views.map(v => `${v.title}:${v.type ?? 'EntityList'}`)));
  assert.equal(detail[0].title, '销售详情页');

  const keyed = routesFor(views, entities, 'tob').filter(line => line.includes('/:record'));
  assert.equal(keyed.length, 1);
  assert.match(keyed[0], /path="\/entity4-detail\/:record"/u);
});

test('模块清单里出现「销售详情」这个操作名，不让那个模块页变成详情页', () => {
  // frappe-complex-03 §5 L23 逐字节:一行模块清单,里面顺带列了「销售详情」这个操作。
  // 它说的是这个模块**能做什么**,不是这一页**是什么**。语句回退给 Detail 的两次命中
  // (这一行和 light-web §3 L26 的「蜡烛与鲜花」)**两次都是假的** —— 0/2,而标题那一侧
  // 在 417 个出厂包上是 111/111。所以 Detail 只从标题读。
  const modules = `# 某销售系统

## 3. 核心对象
- **销售**：字段包括客户、成交价、日期。

## 5. 功能模块
- 销售管理：销售添加（含客户类型、产品选择）、销售列表、销售详情、销售编辑、销售导出。
`;
  // `MODULE_SUFFIX` 把「销售管理」剥成「销售」是绑实体那一步的事,页面自己的 label 仍是原文。
  const page = prdProsePages(modules).find(item => item.label === '销售管理');
  assert.ok(page, JSON.stringify(prdProsePages(modules).map(p => p.label)));
  assert.notEqual(page.kind, 'Detail',
    '模块清单里的「销售详情」是一个操作名，不是这一页的形状');
  // 这一行还得**真的**不长出详情页 —— 只断言 kind 会漏掉下游又把它接回来的情况。
  const entities = [{
    name: 'Entity4',
    label: '销售',
    fields: [{ name: 'field1', label: '客户', type: 'text' }],
  }];
  const { views } = viewsFor(modules, entities);
  assert.equal(views.filter(view => view.type === 'EntityDetail').length, 0,
    JSON.stringify(views.map(v => `${v.title}:${v.type ?? 'EntityList'}`)));
});

test('`verify` 的 surface-kind 词表不因此多出一条 Detail 要求', () => {
  // `surfaceKindsNamed` 同时是 `surfaceKindReport` 读的那张表,而那是 `verify` 的一道门:
  // 要求句里写了「详情」就判定产品必须交一个 Detail 页,那是给这道门凭空加一条全新的失败,
  // 而不是把已有的能力接通。默认词表(门读的那份)不含 Detail。
  assert.deepEqual(surfaceKindsNamed('订单详情'), [],
    '默认词表不认 Detail —— 否则 verify 会开始要求一个它从前不要求的页面');
  assert.deepEqual(surfaceKindsNamed('订单详情', { singleRecord: true }), ['Detail'],
    '显式要求单记录词汇的调用方才拿得到它');
  // 已有的那几个一个都不能少。
  assert.deepEqual(surfaceKindsNamed('数据看板'), ['Dashboard']);
  assert.deepEqual(surfaceKindsNamed('拖拽卡片'), ['Board']);
  // 「详情」是最弱的限定词:一句同时说了看板和详情,作者要的是看板。
  assert.equal(surfaceKindsNamed('订单详情看板', { singleRecord: true })[0], 'Board');
});

test('`RAW_TYPE` 认得 Detail，用的是 417 个包自己的拼法', () => {
  // 这一行是整条链上唯一断掉的那个键。`rawViewType('Detail')` 从前答 `null`,于是
  // `pageSurfaces` 里 `named` 永远是 null,`render-app.mjs` 的 `paramRoutes` 永远是空数组。
  assert.equal(rawViewType('Detail'), 'EntityDetail');
  // 出厂语料 417 个包:100 个视图写 `EntityDetail`,15 个写 `DetailView`,多数派是前者。
  // 写成规范名 `Detail` 会漏过 forge 的每一张 raw-type 白名单(`MANAGED_COLLECTION`、
  // `validate-app-contract`、`browser-qa-collector` 全部按 raw 名 key)。
  assert.notEqual(rawViewType('Detail'), 'Detail');
  // 没被这次改动碰到的那几个照旧。
  assert.equal(rawViewType('List'), 'EntityList');
  assert.equal(rawViewType('Board'), 'KanbanBoard');
  assert.equal(rawViewType('Timeline'), null, 'Timeline 仍然故意不在表里');
});

test('详情页不声明写操作', () => {
  // 详情页画的是一条记录的字段,不画「新建」。声明了 create 只会把「少一个按钮」换成
  // `capabilities.undrawable` —— 和 `Timeline`/`ChartView` 待在 `DRAWS_COMMANDS` 外面
  // 是同一个理由。
  const { views } = viewsFor(MEMORIAL, ENTITIES);
  const detail = views.find(view => view.type === 'EntityDetail');
  assert.equal(detail.actions, undefined,
    `详情页不该带 actions：${JSON.stringify(detail.actions)}`);
  // 而列表页照旧带着它的动词 —— 这次改动不许把写操作从表上拿走。
  const list = views.find(view => view.entity === 'Comment');
  assert.ok(Array.isArray(list.actions) && list.actions.length > 0,
    '评论表仍要能删评论');
});

test('渲染器把带参路由排在全部字面路由之后', async () => {
  // wouter 的 `<Switch>` 渲染第一个匹配的孩子,所以 `/memorial/:record` 排在
  // `/memorial/photos` 前面会把 record 绑成 "photos",那一页不是 404 而是详情页在找一条
  // 叫 photos 的记录 —— 看起来像功能,实际上不可达。实测过一次:一个交付出去的纪念馆有
  // 4 个公共页这样消失。这里连着渲染器一起量,不只量视图。
  const views = [
    { id: 'memorial-detail', type: 'EntityDetail', title: '纪念馆', entity: 'Entity1' },
    { id: 'entity1-list', title: '逝者', entity: 'Entity1', columns: ['field1'] },
    { id: 'comment-list', title: '评论', entity: 'Comment', columns: ['field1'] },
  ];
  const routes = routesFor(views, ENTITIES);
  const keyedAt = routes.findIndex(line => line.includes('/:record'));
  assert.ok(keyedAt > -1, '带参路由要在');
  for (let index = keyedAt; index < routes.length; index += 1) {
    assert.ok(routes[index].includes('/:record'),
      `带参路由之后不许再出现字面路由：${routes[index]}`);
  }
});

test('一份不谈单记录页的请求，一条带参路由都不长', async () => {
  // 这一条护的是反面:新增的读法不许在没人要求的地方开路由。整份 PRD 既不说「详情」也不说
  // 「独立 URL」,产物里带参路由必须是 0 条 —— 否则每个产品都会多出一批没人写过的地址。
  const plain = `# 某后台

## 3. 核心对象
- **逝者**：字段包括全名、主照片、出生日期、墓穴编号。
- **评论**：字段包括提交者姓名、城市、内容。

## 7. 页面与信息架构
- 逝者管理页
- 评论管理页
`;
  const { views } = viewsFor(plain, ENTITIES);
  assert.equal(views.filter(view => view.type === 'EntityDetail').length, 0);
  const routes = routesFor(views, ENTITIES);
  assert.equal(routes.filter(line => line.includes('/:record')).length, 0,
    `没人要求单记录页时不许有带参路由：\n${routes.join('\n')}`);
  // 而这份请求原本该有的页一个都不能少。
  assert.ok(routes.some(line => line.includes('path="/entity1-list"')));
  assert.ok(routes.some(line => line.includes('path="/comment-list"')));
});

test('渲染出来的详情页文件真的读那个路由参数', async () => {
  // 路由存在不等于它有用:`/memorial/:record` 若渲染的组件不读 `record`,每条地址还是同一页。
  // 这里把视图文件生成出来,量它是否引用了那个参数。
  const root = await scratchDir('r18b-detail-');
  const views = [
    { id: 'memorial-detail', type: 'EntityDetail', title: '纪念馆', entity: 'Entity1' },
  ];
  const paths = viewRoutePaths(views).paths;
  const contract = {
    name: 'Fixture',
    defaultRole: 'admin',
    roles: [{ id: 'admin', label: '管理员' }],
    entities: ENTITIES,
    views: views.map(view => ({
      ...view, archetype: 'EntityDetail', path: paths.get(view.id) ?? `/${view.id}`,
    })),
    navigation: [{ label: '纪念馆', view: 'memorial-detail' }],
  };
  const app = appTsx(contract, 'toc', {}, false, computeCanonicalKinds(contract), null);
  await mkdir(path.join(root, 'client/src'), { recursive: true });
  await writeFile(path.join(root, 'client/src/App.tsx'), app);
  const written = await readFile(path.join(root, 'client/src/App.tsx'), 'utf8');
  // 两条路由指向**同一个**组件:那个组件读 `:record` 时是一条记录页,读不到时是它自己那一页。
  const literal = written.indexOf('path="/memorial-detail"');
  const keyed = written.indexOf('path="/memorial-detail/:record"');
  assert.ok(literal > -1 && keyed > -1);
  assert.ok(literal < keyed, '字面路由必须排在带参路由之前');
  assert.match(written.slice(keyed, keyed + 160), /component=\{MemorialDetailView\}/u,
    '带参路由复用详情视图那个组件，而不是另造一个');
});
