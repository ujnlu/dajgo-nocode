// What a View lets you do, when the pack never said.
//
// `actions` on a View is the whole vocabulary three separate readers work from. The
// brief prints `actions: create,update` beside the View and prints nothing at all when
// the list is empty. The projection gate asks for a create entry only when the View
// declares one -- `view.__hasCreate` is that field and nothing else. And the browser
// pass builds what it will try to do on a route from `viewActionIds(view)`. So a View
// declaring no actions is not a View whose commands are still undecided: it is a
// read-only page, decided by omission, and no gate downstream can object because every
// one of them reads the same empty list.
//
// The catalogue decides it that way often. 3,392 of its 4,951 Views declare no
// actions, and 37 of them declare `delete`. `derive` synthesizes `['create','update']`
// -- but only when the payload declares no Views at all, so a caller that authored its
// own Views ships whatever it happened to type, which on one measured 59-View console
// was nothing on 34 of them, including the lists over 餐桌, 菜品 and 会员档案.
//
// What that ships is a product whose capability is real everywhere except on screen. A
// delivered 服务订单 console rendered a table, a search box, an empty 状态管理 column
// and 当前没有记录 -- over an entity whose roles grant read/create/update/delete, whose
// server implements all four, and whose `useCreateRecord` was sitting in `@/business`
// unimported. The user read it as a broken product, and they were right: nothing on
// that page could add, edit or remove a record.
//
// So this fills the field in from the permissions the contract already declares,
// before the shell is opened and before the brief is rendered. It is a default and not
// an override -- a View that declares its own actions is left exactly as the pack wrote
// it -- and it invents nothing: the verbs come from `roles`, which the domain API is
// already compiled from.

import { writeFile } from 'node:fs/promises';
import path from 'node:path';
import { readJson } from './read-json.mjs';

const SHIPPED = 'industry/final-app-definition.json';

// Ordered so the written list reads the way the brief prints it and the way an author
// builds it: the entry control, then the editor, then the destructive one.
const VERBS = ['create', 'update', 'delete'];

// The View types that render a collection somebody maintains.
//
// An allowlist, against 106 types the catalogue uses. A denylist would have to be
// right about `ForecastTrendView`, `ScorecardView`, `ConversionFunnelView` and eighty
// more, and being wrong about one of them puts a 新建 on a chart -- a control promising
// a capability the product does not have, which is the one failure this Skill refuses
// everywhere else. A missing button costs a repair round; an invented one ships.
const MANAGED_COLLECTION = new Set([
  'EntityList',
  'KanbanBoard',
  'CatalogView',
  'GalleryView',
  'ContactView',
  'InventoryView',
  'CalendarView',
  'BookingView',
  'BookingGridView',
  'TeamMembersView',
  'ObjectManagerView',
  'RelatedListView',
  'DispatchBoardView',
  'ChecklistView',
  'ServiceConsoleView',
]);

// The allowlist as a question, because two places ask it and only one of them used to.
//
// `derive` back-fills a granted `delete` onto a View that declares create or update, for
// the same reason this file fills in a View that declares nothing: a capability with no
// control on screen reads as a broken product. It did not consult this set, so it added
// the verb to Forms and Dashboards as well — surfaces that draw create and nothing else.
// Measured on a generated household product: 8 of its Views were given a `delete` they
// cannot render, and `nocode verify` then reported all 8 back under
// `capabilities.undrawable`. The two halves of one decision, disagreeing.
export function maintainsCollection(viewType) {
  return MANAGED_COLLECTION.has(String(viewType ?? ''));
}

// 这几种面**画不出行上的控件**,所以它们只配收到 `create`。
//
// `MANAGED_COLLECTION` 回答的是「这是一批由人维护的记录吗」,而它被当成了「这个面画得出
// 全部四个动词吗」——两个问题,一个答案。日历是第一个把差别顶出来的:它按天画格子,格子里是
// 条目而不是行,渲染器没有给条目挂编辑和删除。于是补齐动作把 `update`/`delete` 填了上去,
// `smoke` 紧接着逐条报 `control-absent`:「契约授予 diner update on MealRecord 而 history
// 声明了它,页面上却没有这个控件」——正是这个文件上面那段注释说要避免的那种「凭空多出来的
// 按钮」,只不过这一次是它自己造的。
//
// 实测(ko-KR 餐饮记录):`history` 是 `CalendarView` 且是落地页,两条 `control-absent`
// 把整趟 smoke 判成 blocked。把日历从行动词里摘掉之后,它照旧收到 `create`(在某一天上
// 新增一条是日历讲得通的动作),而编辑与删除留在列表和详情上。
//
// 只摘量过的那一个。`BookingView` / `BookingGridView` 是同一族的日期网格,很可能一样画不出
// 行控件,但没有量过——写在这里而不是顺手加进去,因为这个文件的整段论证就是「宁可少一个按钮,
// 不可多一个按钮」,而它对称的另一半是「宁可少摘一个,不可凭猜摘」。
const ROW_CONTROLS_UNDRAWN = new Set(['CalendarView']);

export function drawsRowControls(viewType) {
  return maintainsCollection(viewType) && !ROW_CONTROLS_UNDRAWN.has(String(viewType ?? ''));
}

export function actionIdsOf(view) {
  return (Array.isArray(view?.actions) ? view.actions : [])
    .map(action => (typeof action === 'string' ? action : action?.id ?? action?.type ?? action?.name))
    .filter(Boolean);
}

// The one entity the View is about. A surface reading several is a composite, and
// which of them a create button would write to is a design decision, not a default.
export function soleEntityOf(view) {
  const named = [view?.entity, ...(Array.isArray(view?.entities) ? view.entities : [])]
    .filter(value => typeof value === 'string' && value.trim().length > 0);
  const unique = [...new Set(named)];
  return unique.length === 1 ? unique[0] : null;
}

// An operational record rather than a read model.
//
// Measured on a shipped 34-entity contract: every analytics projection in it --
// `SalesPerformanceView`, `CustomerRankingView`, `ServiceExecutionView`,
// `BanquetAnalyticsView`, `PlatformAnalyticsView` -- carries no state field, and every
// one of the 28 entities that does is something a person creates and then works. The
// admin role grants `create` on all 34 alike, so the permissions alone cannot tell
// them apart; the state machine can.
// A read model, said the only way this corpus can say it.
//
// `isOperationalRecord` below answers 「有没有生命周期」 and was being used to answer a
// different question — 「这个实体是不是一份读出来的投影」. Those coincide on the contract it
// was measured against and not on the corpus: **309** entities sit on a view type that
// already declares itself a maintained collection (`EntityList`, `KanbanBoard`, …) and are
// denied their granted CRUD by the lifecycle test, and only **2** of them read as a
// projection. The other 307 are 菜品, 技师, 护理项目, 可预约时段, 婚礼回执 — catalogue and
// detail records a person creates and maintains, which simply have no states to move
// through. A delivered console was scored on exactly that: 「在仪表盘增加真正的快速新增区」,
// on a product whose 类别 and 预算 pages had no 新建 anywhere, while the roles granted all
// four verbs on both.
//
// `entity.kind` would be the honest key — the client contract even types it
// `'domain-entity' | 'settings-aggregate' | 'read-model'` — and it is **null on all 1,470
// corpus entities**, so it cannot be the discriminator today.
//
// So the surface stays the primary answer (`maintainsCollection` on the *view type*: an
// analytics projection is drawn on a chart, not on an EntityList) and this is the narrow
// second guard, calibrated over the same 1,470:
//
//   an entity *named* `…View`      0 / 1470   ← and all five the comment below cites
//   a report / analytics phrase   10 / 1470   ← 7 of them have lifecycles and are unaffected
//
// Kept as an exclusion rather than an inclusion because this file's own rule says which
// way to err: 「A missing button costs a repair round; an invented one ships.」 When the
// words do not say projection, the view type has already said collection.
const READS_AS_PROJECTION =
  /View$|(?:analytics|ranking|performance|statistics|scorecard|funnel|leaderboard|kpi)(?=[A-Z_\s]|$)|\b(?:report|summary|overview|trend|snapshot)\s*(?:view|model|data)?\b|统计(?:表|视图|数据|报表)?$|报表$|看板$|分析(?:表|视图|数据)?$|排行(?:榜)?$|概览$|快照$|效果数据$/iu;

export function readsAsProjection(entity) {
  if (!entity) return false;
  // 名字和标签**分开**试，不是拼成一串再试。拼起来会同时废掉两个锚点：`View$` 落在
  // 「SalesPerformanceView 销售业绩」的末尾匹配不上，而 `performance\b` 在
  // `PerformanceView` 里也没有词边界。这条正是这个仓库反复付过账的那种 —— 一条读起来对、
  // 量的却是另一个字符串的判据，而它答错的方向是「静默放行」。
  return [entity.name, entity.label]
    .filter(part => typeof part === 'string' && part.trim() !== '')
    .some(part => READS_AS_PROJECTION.test(part));
}

export function isOperationalRecord(entity) {
  if (!entity) return false;
  if (typeof entity.stateField === 'string' && entity.stateField.trim().length > 0) return true;
  // Not `field?.type === 'status'` alone: a closed-option selector with no `transitions`
  // (a payment method, a customer type, a priority label) is `type: 'status'` too, and is
  // not a lifecycle. Measured on a real run: `PaymentRecord.method` (现金/汇款EFT/信用卡单次/
  // 信用卡分期, no transitions) qualified an entity as operational while `SalesOrderItem`,
  // with byte-identical role grants and no status-typed field at all, did not -- one View
  // got its actions defaulted and the structurally-identical other did not, for a reason
  // neither view's own declaration explained.
  return (entity.fields ?? []).some(field => Array.isArray(field?.transitions) && field.transitions.length > 0);
}

// What any role may do to this entity. `roles` is `{defaultRole, roles: {...}}` in a
// shipped contract and a bare map in some pack payloads, and both reach here.
export function grantedVerbs(contract, entityName) {
  const declared = contract?.app?.roles ?? {};
  const roles = declared.roles && typeof declared.roles === 'object' ? declared.roles : declared;
  const entries = Object.values(roles).filter(role => role && typeof role === 'object');
  // A contract with no roles at all grants nothing and forbids nothing -- there is no
  // permission layer to read. `create` and `update` are what `derive` synthesizes in
  // the same situation, and this stays consistent with it rather than shipping a
  // product where nothing can be written because nobody was declared.
  if (entries.length === 0) return ['create', 'update'];
  const granted = new Set();
  for (const role of entries) {
    // `access: '*'` is a grant over every entity written without naming one, and it is
    // not a rare shape: it is what `derive` writes for the `admin` role whenever the
    // payload declares no roles, and what a pack writes for the role that may do
    // everything. Reading `entities` alone made such a role grant *nothing* here -- so a
    // contract whose only role may do anything looked, to this defaulter, like one that
    // may do nothing, `viewActionDefaults` skipped every View over it, and the product
    // shipped read-only. The server does not read it that way: `compile-contract-app`
    // answers `true` for `access === '*'` on every verb, so the capability was real and
    // only the controls were missing.
    if (role?.access === '*') {
      for (const verb of VERBS) granted.add(verb);
      continue;
    }
    const grant = role?.entities?.[entityName];
    if (!grant || typeof grant !== 'object') continue;
    for (const verb of VERBS) if (grant[verb] === true) granted.add(verb);
  }
  return VERBS.filter(verb => granted.has(verb));
}

export function viewActionDefaults(contract) {
  const app = contract?.app ?? {};
  const entities = new Map((app.entities ?? [])
    .filter(entity => entity?.name)
    .map(entity => [entity.name, entity]));
  const defaults = [];
  for (const view of app.views ?? []) {
    if (!view?.id) continue;
    // A surface that says it is read-only. The archive beside a live list, the history page
    // whose records another page maintains — 「历史订单默认只读；修订需要明确权限和审计记录」
    // was an acceptance review's P1 against a product where the same entity reached five
    // pages that could each create, edit and delete it.
    //
    // It has to be its own key, because the obvious spelling is taken: `actions: []` means
    // "not decided" here and always has, and it cannot be re-read as "read-only" without
    // taking the controls off the Views that use it that way. Measured over the 416 shipped
    // packs: 67 Views declare an empty list and **66 of them are filled in by this function
    // today** — `*-mine`, `moderation-queue`, `*-management` — so that re-reading would ship
    // 66 pages with no way to add or change a record.
    if (view.readOnly === true) continue;
    if (actionIdsOf(view).length > 0) continue;
    if (!maintainsCollection(view.type)) continue;
    const name = soleEntityOf(view);
    if (!name) continue;
    const entity = entities.get(name);
    // 生命周期是**够用**的理由，不是**必要**的理由：一个有状态机的实体当然由人维护，而一个
    // 目录实体（菜品、技师、可预约时段）同样由人维护，它只是没有状态要走。挡住的应该是读出来
    // 的投影，而那由 `readsAsProjection` 单独回答 —— 见它上面那段标定。
    if (!isOperationalRecord(entity) && readsAsProjection(entity)) continue;
    const granted = grantedVerbs(contract, name);
    const actions = drawsRowControls(view.type)
      ? granted
      : granted.filter(verb => verb === 'create');
    if (actions.length === 0) continue;
    defaults.push({ view: view.id, entity: name, actions });
  }
  return defaults;
}

export async function applyViewActionDefaults(appRoot, { recompile } = {}) {
  const root = path.resolve(appRoot);
  const contract = await readJson(path.join(root, SHIPPED));
  if (!contract?.app) return null;

  const defaults = viewActionDefaults(contract);
  if (defaults.length === 0) return null;

  const byId = new Map(defaults.map(entry => [entry.view, entry.actions]));
  contract.app.views = (contract.app.views ?? []).map(view => (byId.has(view.id)
    ? { ...view, actions: byId.get(view.id) }
    : view));
  await writeFile(path.join(root, SHIPPED), `${JSON.stringify(contract, null, 2)}\n`);
  // The client contract and the View stubs are written from this file a few lines
  // later in `scaffold`, so they pick the change up for free. `recompile` is here for
  // the callers that run after that point.
  if (recompile) await recompile(root, contract);

  return {
    defaulted: defaults.map(entry => `${entry.view}=${entry.actions.join(',')}`),
    detail: `${defaults.length} View(s) declared no actions and render a collection over an entity `
      + 'the roles grant writes on. Their `actions` are now those grants, so the brief prints them, '
      + 'the projection gate asks for the controls, and the browser pass exercises them.',
    yours: 'The controls themselves. `useCreateRecord` / `useUpdateRecord` / `useRemoveRecord` from '
      + '`@/business` are what makes each one a command, `usePermissions` is what decides whether '
      + 'this actor sees it, and a create form on a list page opens in an overlay.',
  };
}
