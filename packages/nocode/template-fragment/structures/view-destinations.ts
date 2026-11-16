// Which View a records panel sends the reader to for the rest of them.
//
// The bug this exists to make untestable-by-hand impossible: `RecentUpdates` picked its
// destination with `CONTRACT.views.find(view => view.entities.includes(entity))`, and on
// a Dashboard that is very often the Dashboard itself. A composite home page names its
// own primary entity in `view.entities` — that is how `DashboardView` decides which
// entity to draw a card for — so the first match is the page the panel is already on: a
// 「查看全部」 link with `data-view-target` pointed at its own id, clicked, going nowhere.
// `toc-landing-view.tsx` made this exact mistake first and its `findActionableView`
// carries the note about the headless-browser run that caught it; this is the same
// mistake in the ToB half of the product.
//
// Three conditions, and each one is a separate way to end up somewhere useless:
//
//   not this page   the self-loop above.
//   reachable       `ViewLink` renders an ordinary anchor whatever the destination is —
//                   it does not consult the actor — so an unreachable id is a link that
//                   opens `ViewRenderer`'s 无权访问. The caller passes the same
//                   `viewReachableBy` test `ViewNav` filters the navigation with, so the
//                   panel can only offer what the navigation already offers.
//   a records exit  a Form is where you go to add one, a Chart aggregates them away, a
//                   Detail is one of them, a Dashboard is a summary. None of those is
//                   "the rest of these records", which is the only thing a five-row
//                   teaser can honestly promise.
//
// Pure, and in a `.ts` rather than a `.tsx` for that reason: `tests/nocode.test.mjs`
// imports it and asserts the choice on synthetic contracts, instead of asserting that
// the component's source text looks right.

// `view-actions.ts` 同样不 import 任何东西,所以这一行不会把 `@/contract` 拖进
// `node --test` —— 这是这个文件此前一个 import 都没有的原因。
//
// 带上 `.ts` 后缀:`start-from-record.test.mjs` 直接 import 这个文件,走的是 Node 的类型
// 剥离,而那条路解析不了省略后缀的说明符(`action-utils.ts` 里省略是安全的,因为没有测试
// 直接加载它)。Vite 两种都认,所以出货那一侧不变。
import { viewAllows } from './view-actions.ts';

/** The part of `ViewContract` this decision reads. */
export type DestinationView = {
  readonly id: string;
  readonly title: string;
  readonly entities: readonly string[];
};

// Preference order, and it is deliberately not `toc-landing-view.tsx`'s `BROWSE_KINDS`.
// That list leads with `Gallery` because a consumer catalogue's "see all" is a wall of
// pictures, and it keeps `Chart` as a last resort because a landing page would rather
// offer something than nothing. A console's exit from a list of recently-changed records
// is the table those records live in, and a chart of them is not an exit at all — so
// `List` leads and `Chart` is absent. A product whose only other surface for the entity
// is a chart or a form gets no link rather than a wrong one, the same way `findBrowseView`
// returns null rather than pointing at a form.
export const RECORD_EXIT_KINDS = ['List', 'Gallery', 'Board', 'Calendar', 'Timeline'] as const;

/**
 * The View a panel of one entity's records should link to, or `null` when this product
 * has none that qualifies.
 *
 * @param views every View in the contract, in contract order
 * @param entity the entity whose records the panel is showing
 * @param currentViewId the View the panel is rendered on — never the answer
 * @param kindOf the canonical kind baked per View at scaffold time (`CANONICAL_KIND`)
 * @param reaches whether this actor can open that View (`viewReachableBy`)
 */
export function recordExitView<View extends DestinationView>(
  views: readonly View[],
  {
    entity,
    currentViewId,
    kindOf,
    reaches,
  }: {
    entity: string;
    currentViewId: string;
    kindOf: (viewId: string) => string | undefined;
    reaches: (viewId: string) => boolean;
  },
): View | null {
  const candidates = views.filter(view =>
    view.id !== currentViewId && view.entities.includes(entity) && reaches(view.id));
  for (const kind of RECORD_EXIT_KINDS) {
    const found = candidates.find(view => kindOf(view.id) === kind);
    if (found) return found;
  }
  return null;
}

/**
 * 一条记录能不能被打开，以及打开到哪里。
 *
 * `recordExitView` 上面那一条答的是「这一堆记录该链到哪个列表」。这一条答的是更前面的一步：
 * **给定一个实体和一条记录，读的人有没有地方可去** —— 全局搜索要先知道这个，才决定这个实体
 * 值不值得搜。搜出来一条点不开的记录，比搜不到更糟。
 *
 * 两档，顺序是有意的：
 *
 *   `record` —— 一个 `Detail` 视图，落在那**一条**记录上。只有 `Detail` 会被生成
 *     `/:record` 路由，别的种类拼 `<path>/<id>` 撞的是 `NotFound`。而且实体必须在
 *     `entities[0]`：`EntityDetailView` 绑的是 `view.entities[0] ?? ''`，排在后面的实体
 *     解析不出记录来。
 *   `list`   —— 没有详情页时退到 `recordExitView`。它落在列表上而不是那一条记录上，所以
 *     调用方要**说出来**（「打开列表」），而不是让人点进去发现不是自己找的那条。
 *
 * 两档都没有就是 `null`：这个实体没有地方可去，搜索不该把它列进来。宁可少一个实体，
 * 也不给一个死链 —— 和 `recordExitView` 「a product whose only other surface is a chart
 * gets no link rather than a wrong one」是同一条。
 *
 * 纯函数，和这个文件里其它几条一样：`node --test` 直接对合成契约断言，而不是拿正则去读
 * 组件源码。
 */
export function recordDestination<View extends DestinationView>(
  views: readonly View[],
  {
    entity,
    currentViewId = '',
    kindOf,
    reaches,
  }: {
    entity: string;
    currentViewId?: string;
    kindOf: (viewId: string) => string | undefined;
    reaches: (viewId: string) => boolean;
  },
): { kind: 'record' | 'list'; view: View } | null {
  const detail = views.find(view =>
    kindOf(view.id) === 'Detail'
    && view.entities[0] === entity
    && reaches(view.id));
  if (detail) return { kind: 'record', view: detail };
  const exit = recordExitView(views, { entity, currentViewId, kindOf, reaches });
  return exit ? { kind: 'list', view: exit } : null;
}

/**
 * 「一格关系指着的那条记录，怎么去」—— 地址的前缀，或者没有。
 *
 * 两份交付被分别判了 `notifications.actionable-event-link-missing` 和
 * `notification.sale-jump-missing`，判词一模一样：通知详情只有打印和关闭，没有可见的事件详情
 * 跳转。而那条通知的 `event` 列就在详情面上，只是被读成了一行字 —— 一条通知的全部意义是
 * 「去看那件事」。
 *
 * 判据全在契约里：目标实体有没有一个这个角色到得了的**记录**落点。没有新键要声明。
 *
 * 两条边界都是「一个点进去 404 的链接比一行不能点的名字更糟」：
 *  - 只认 `kind === 'record'`。落到列表页上的出口去不到那**一条**记录，而一个写着人名却打开
 *    整张表的链接是在骗读者。
 *  - **目标 View 声明了 `routeParam` 就返回 null。** 关系列存的可能是行 id，也可能是目标的
 *    标识串（种子写标识串，表单的 `Select` 写行 id）。没有 `routeParam` 时
 *    `entity-detail-view.tsx` 的第三层兜底把整行的字符串值都比一遍，两种都解析得出来；一旦
 *    声明了 `routeParam`，只比那一列 —— 存的是标识串就是一个 404。
 *
 * 纯函数，和这个文件里其它几条一样：`node --test` 直接对合成契约断言。
 */
export function relationJumpBase<View extends DestinationView & {
  readonly path: string; readonly routeParam?: string;
}>(
  views: readonly View[],
  {
    entity,
    kindOf,
    reaches,
  }: {
    entity: string;
    kindOf: (viewId: string) => string | undefined;
    reaches: (viewId: string) => boolean;
  },
): string | null {
  const found = recordDestination(views, { entity, currentViewId: '', kindOf, reaches });
  if (!found || found.kind !== 'record') return null;
  if (typeof found.view.routeParam === 'string' && found.view.routeParam !== '') return null;
  const base = found.view.path.replace(/\/+$/u, '');
  return base === '' ? null : base;
}

/**
 * 从这条记录**开始做一件事**的那个 View,或者没有。
 *
 * `recordDestination` 回答的是「这条记录还能去哪儿看」——一个读的出口。这一条回答的是另一半:
 * 「拿这条记录能开始什么」。判据整个来自契约,没有新键要声明:一个 View 声明了 `create`,
 * 它写的那个实体又声明了一条**必填**关系指回当前这条记录的实体 —— 那么这个 View 就是
 * 「用这件东西新建一条」的地方。一件纹身作品 → 模拟构图(`Composition.artwork` 必填指向它),
 * 一个服务 → 预约,一份保单 → 理赔,一个商品 → 订单,形状都是同一个。
 *
 * 这是从一次验收倒推出来的:请求写着「顾客从目录点一个作品后进入模拟与预约流程」,而目录卡
 * 点开只有一个查看大图的弹窗 —— 产品把模拟页放在了导航里,点作品到不了它。契约里其实已经
 * 写着这条路(Composition 的必填 `artwork` 关系 + simulator 的 `create`),只是没有人读它。
 *
 * `dependents` 由调用方从契约算出来(哪些实体有一条必填关系指向 `entity`),这个文件保持纯的、
 * 可以在测试里对着合成契约断言 —— 和它旁边两个函数同一个理由。
 */
export function startFromRecordView<View extends DestinationView & { readonly path?: string; readonly actions?: readonly string[] }>(
  views: readonly View[],
  {
    entity,
    dependents,
    reaches,
    mayCreate,
    kindOf,
    currentViewId = '',
  }: {
    entity: string;
    dependents: readonly string[];
    reaches: (viewId: string) => boolean;
    /** 这个角色到底能不能在那个实体上新建。到得了 ≠ 建得了。 */
    mayCreate: (entityName: string) => boolean;
    kindOf?: (viewId: string) => string | undefined;
    currentViewId?: string;
  },
): View | null {
  if (!entity || dependents.length === 0) return null;
  const owned = new Set(dependents);
  const candidates = views.filter(view =>
    view.id !== currentViewId
    && owned.has(view.entities[0] ?? '')
    && viewAllows(view, 'create')
    && mayCreate(view.entities[0] ?? '')
    && reaches(view.id));
  if (candidates.length === 0) return null;
  // 为「做一条」专门造的那一页优先于浏览面。两者都声明了 `create`,但一个 Gallery 的
  // `create` 是列表右上角那个「新建」按钮,而一个 Form 就是这件事本身 —— 把人送到前者,
  // 他还要在一屏记录里再找一次入口。实测:第一版按声明顺序取,于是「用作品新建构图」把人
  // 送到了构图列表页而不是模拟器。
  const rank = (view: View) => (kindOf?.(view.id) === 'Form' ? 0 : 1);
  return [...candidates].sort((a, b) => rank(a) - rank(b))[0] ?? null;
}

/** The part of the contract a "where does this role belong" decision reads. */
export type ReachableEntry = { readonly view: string };
export type ReachableView = { readonly id: string };

/**
 * The first destination this actor can actually open, in the order the reader sees them.
 *
 * Two callers, and they were the same rule written once and missing once. `ViewRenderer`'s
 * refusal page has resolved its 「返回…」 button this way since a delivered console offered
 * 返回运营总览 while standing on 运营总览. The **root route** did not: `App.tsx` generated
 * `<Route path="/"><Redirect to={firstPath} /></Route>`, a literal, and `firstPath` is
 * `CONTRACT.views[0]` — a console's home dashboard, which is the one page a scoped role is
 * least likely to hold. An acceptance review of a delivered ko-KR security console read the
 * consequence off the address bar: 「保安状态直接访问根路径会先进入 /dashboard，随后显示"无权限"，
 * 应该直接跳转 /vehicle-search」. The product knew where that role belonged — the navigation
 * beside the refusal was listing it — and the entry point was the one place that did not ask.
 *
 * `navigation` order rather than `views` order, because that is the list the reader can see;
 * `views` is the fallback for a contract that declares no navigation at all. Returns `null`
 * for a role with no reachable destination — a contract defect that `capability-coverage`
 * and `navigation-access` report, and that a redirect loop would hide.
 */
export function firstReachableView(
  navigation: readonly ReachableEntry[],
  views: readonly ReachableView[],
  reaches: (viewId: string) => boolean,
  options: { readonly excluding?: string; readonly preferred?: string } = {},
): string | null {
  const entries = navigation.length > 0
    ? navigation.map(entry => entry.view)
    : views.map(view => view.id);
  if (options.preferred && entries.includes(options.preferred) && options.preferred !== options.excluding && reaches(options.preferred)) return options.preferred;
  return entries.find(candidate => candidate !== options.excluding && reaches(candidate)) ?? null;
}

/** Return only to a page the newly authenticated role can open. Direct denied visits remain denied. */
export function authorizedSignInDestination(next: string | null, allowedPaths: readonly string[]): string {
  if (!next?.startsWith('/') || next.startsWith('//')) return '/';
  try {
    const origin = 'https://local.invalid';
    const target = new URL(next, origin);
    if (target.origin !== origin) return '/';
    const reachable = allowedPaths.some(path => target.pathname === path
      || (path !== '/' && target.pathname.startsWith(`${path.replace(/\/$/u, '')}/`)));
    return reachable ? `${target.pathname}${target.search}${target.hash}` : '/';
  } catch {
    return '/';
  }
}
