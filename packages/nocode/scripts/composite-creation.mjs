/**
 * 一笔「父 + 必需子行」的记录,读者能不能在**一个**表面上一次建完。
 *
 * 实测现象(D8.2 = 0.5):黄金流程是「建一笔销售,含明细与付款」,而生成出来的产品要开
 * **三次**表单 —— 先在销售列表页建 Sale,再进它的详情页建 SaleItem,再回来建 Payment。
 * 中间那两步还必须按这个顺序:`related-records.tsx` 的「新增 · 明细」读的是**这条宿主行**
 * 随记录下发的 `_createRelated["SaleItem.sale"]`,那条宿主行得先存在,按钮才画得出来。
 * 一次业务动作被切成三次表单提交,而其中两次的入口藏在第一次的产物里面。
 *
 * ---------------------------------------------------------------------------------------
 * 判据从哪推出来 —— 它是 `record-invariants.ts` 的 `childRequirementsOf` 逐条复刻,
 * 不是另造的一套。
 *
 * 那个函数(提交 2a3d4fc0)已经能机械判出「哪个实体有必需子行集合」,判据是
 * 「**无过滤的** sum/count rollup + 这个实体有生命周期」,而它自己的注释记着这条判据的来历:
 * 那 4 份手写过 `requiresChildren` 的载荷里,被要求的子行集合**每一份**都恰好是一条无过滤
 * rollup 聚合的那一批(`JournalEntry`←`JournalLine`、`Orcamento`←`ItemOrcamento`、
 * `Service`←`ServiceUpdate`、`Dava`←`Taraf`)。
 *
 * 复用它而不是重定一套,是因为两头问的是同一件事的两半:
 *
 *   运行时那一半(`emptyRollupProblem`)—— 一笔没有子行的父记录,**推进不了**。它在离开
 *     初态那一次推进上拦。
 *   创建表面这一半(本文件)—— 那笔一定会被拦住的记录,读者有没有一个地方能一次建完整。
 *
 * 于是这道门报出来的每一条,在运行时都有一条对应的拒绝在等着。反过来说也成立:判据要是这里
 * 松一点、那里紧一点,就会出现「门说没问题而运行时拦住了」或者「门要求内联而运行时根本不拦」
 * 两种噪音。共用一条判据是这条设计里唯一不该动的地方。
 *
 * 四条边界照抄,理由也照抄(原文在 `record-invariants.ts` 的 `childRequirementsOf` 上):
 *   1. 有生命周期才算。没有「离开初态那一次推进」的实体,不存在非得一次建完的理由 ——
 *      它的子行随时补都行,补的时候没有任何一扇门是关着的。
 *   2. 带 `where` 的条件聚合不算。`where` 说的是「哪些行算数」,它的 0 有第二种读法
 *      (子行有,但全被过滤掉了)。
 *   3. average/min/max 不算 —— 它们的空集是 `null` 不是 0,运行时那一头也不拦。
 *   4. `requireChildren: false` 关整个实体,`{ 列名: false }` 关单列。关的是列而不是实体:
 *      一份 PRD 说得出「未付款也能先发货」而说不出「没有商品也能发货」。
 *
 * 另加一条这道门自己的边界:**父实体得真的有一个能建它的表面**。一个只读的列表页上不存在
 * 「建得完整不完整」这个问题 —— 那道题在别的门上(能不能建)。
 *
 * ---------------------------------------------------------------------------------------
 * 什么算「答案」。
 *
 * 视图上任何一个声明了内联子行、并且指名了**那个子实体**的块:`childForms` / `inlineChildren`
 * / `createWith`。三个键都收,因为这个词在语料里还没有定型 —— 而判据的实质不在键名上,在
 * 「指名的实体对不对」:挂着另一个实体的内联块不是这道题的答案,它解决的是另一件事。
 *
 * 两条必需子行集合就报两条,补了一条仍报剩下那一条。部分答案不是答案:销售有明细没付款,
 * 那笔记录照样推进不了,读者照样要开第二次表单。
 *
 * ---------------------------------------------------------------------------------------
 * 语料标定 —— `bench/payloads/*.json` + `docs/verification/justice-loop/{inputs,runs}/*​/payload.json`
 * 共 **72** 份载荷(有实体的那些):
 *
 *   合成出必需子行集合、且父实体有创建表面的       **32 份 = 44.4%**,共 88 条
 *   一条都不报的                                       40 份
 *
 * 命中的形状正是评测里那一条:`nightpos` 的 `Order.lineCount←OrderLine`、`j20-ecar` 的
 * `Quote.totalCost/totalSale/itemCount←QuoteItem`、`j29-accounting` 与 `j33-sanad` 的
 * `JournalEntry.debitTotal/creditTotal←JournalLine`、`frappe-complex-06-rental-r29` 的
 * `Orcamento.subtotal←ItemOrcamento` —— 每一条都是「一张单子加它的明细」,而每一条现在都要
 * 开两次表单。其中两条(`ItemOrcamento`、`JournalLine`)正是 `childRequirementsOf` 注释里
 * 那 4 份手写声明点名的那批子行,判据在两处对上了同一批数据。
 *
 * 反例(应当保持沉默的那些)有名有姓,而且每一条的沉默各有出处:
 *   - `j26-meals` 的 `Restaurant.visits` 与 `j18-bazar` 的 `Category.productCount` 都是无过滤
 *     count rollup,但这两个父实体**没有生命周期**(第 1 条边界)。一家餐厅、一个商品分类
 *     不会「推进」,它的关联行随时补都行,不存在非得一次建完的理由。
 *   - `complex-saas-08-sanad` 的三条 rollup(`Farm.openTasks`、`Farm.auctionRevenue`、
 *     `Auction.lotsTotal`)父实体都**有**生命周期,而三条**全带 `where`**(第 2 条边界)——
 *     `openTasks` 数的是「未完成的那些」,它的 0 是「都做完了」而不是「一条都没有」。
 *   - 剩下 21 份压根没有无过滤 sum/count rollup:判据在它们身上什么都没说。
 *
 * 命中率 44.4% 是这条缺陷的形状而不是判据太松:这些载荷里有一半多的产品**没有**「一张单子
 * 加它的明细」这种结构(纯目录、纯预约、纯台账),而有的那些几乎全都要开两次表单。
 *
 * ---------------------------------------------------------------------------------------
 * 为什么只报不补。
 *
 * 补一个内联子行块要替作者决定三件他才知道的事:
 *
 *   一、**哪几列进内联表**。一笔明细可能有 12 列(商品、规格、数量、单价、折扣、税率、
 *       备注……),而内联子行表能放下的是 3 到 5 列。挑哪几列是产品决定 —— 挑错了,读者要
 *       为了填一列展开一个二级弹窗,那比现在的三个串行弹窗更糟。
 *   二、**几条起步**。一笔销售默认给 1 行空明细还是 0 行,决定了「必填」这句话在界面上什么
 *       时候说出来。给 0 行,读者点了保存才知道要加明细;给 1 行,一笔真的不需要明细的记录
 *       (如果作者关掉了开关)会带着一行填不完的空行。
 *   三、**父记录的哪些列先写**。内联子行要引用父记录的 id,而父记录还不存在 —— 这要么是一次
 *       事务里两跳写入,要么是先建父再建子的补偿逻辑。哪一种取决于这个产品的一致性要求,
 *       而 `repository.ts` 那一头的事务边界不是这道门能替它定的。
 *
 * 而且这道门自动补的后果会立刻被另一道门抓住:`exactFieldProjection` 按声明的 `columns`
 * 逐列核对渲染结果,凭空塞进去的内联块会让那张表整张报红 —— 和 `summary-derivable.mjs`
 * 写的是同一条:「把一条可核对性的债换成一条渲染断言的红」。
 *
 * 所以报的是一道题,答案写在 payload 里:在那个父实体的创建视图上声明一个 `childForms`,
 * 指名子实体和那条 via 关系,并挑好进内联表的那几列。
 */

/** 汇总的空集是 0 的那一档 —— 只有这一档的「合计为 0」等于「一条子行都没有」。见上。 */
const EMPTY_IS_ZERO = new Set(['sum', 'count']);

/** 一个视图上,声明内联子行的那几个键。三个都收,理由见文件头。 */
const INLINE_CHILD_KEYS = ['childForms', 'inlineChildren', 'createWith'];

function entitiesOf(app) {
  return Array.isArray(app?.entities) ? app.entities : [];
}

function viewsOf(app) {
  return Array.isArray(app?.views) ? app.views : [];
}

/** 这个视图讲的是哪几个实体 —— 两种写法都在语料里出现过。 */
function viewEntities(view) {
  if (Array.isArray(view?.entities)) return view.entities.filter(name => typeof name === 'string');
  return typeof view?.entity === 'string' ? [view.entity] : [];
}

/**
 * 这份契约里每一条「必需子行集合」。
 *
 * `childRequirementsOf`(record-invariants.ts)的静态那一半,判据逐条一致 —— 两头共用一条
 * 判据的理由在文件头。这里多带 `child` 与 `via`:那一头只需要知道拦哪一列,这一头要知道
 * 内联表该装哪个实体。
 */
export function childRollupRequirements(app) {
  const found = [];
  for (const entity of entitiesOf(app)) {
    const parent = typeof entity?.name === 'string' ? entity.name : '';
    if (parent === '') continue;
    const fields = Array.isArray(entity.fields) ? entity.fields : [];
    // 「推进」得有个状态机才谈得上。两种形状都问,和 `childRequirementsOf` 同一个理由:
    // 编译过的契约把状态机提到 `stateMachines`,原始载荷把 `transitions` 挂在那一列字段上。
    // 只认一种,这道门会在其中一条路上整体静默失效。
    const hasLifecycle = (Array.isArray(app?.stateMachines) ? app.stateMachines : []).some(machine =>
      machine?.entity === parent && Array.isArray(machine?.transitions) && machine.transitions.length > 0)
      || fields.some(field => Array.isArray(field?.transitions) && field.transitions.length > 0);
    if (!hasLifecycle) continue;
    const switches = entity.requireChildren;
    if (switches === false) continue;
    for (const field of fields) {
      const spec = field?.rollup;
      if (!spec || typeof spec !== 'object' || Array.isArray(spec)) continue;
      const rollup = typeof field?.name === 'string' ? field.name : '';
      if (rollup === '') continue;
      if (!EMPTY_IS_ZERO.has(spec.aggregate)) continue;
      if (typeof spec.entity !== 'string' || !spec.entity) continue;
      if (typeof spec.via !== 'string' || !spec.via) continue;
      if (spec.aggregate === 'sum' && (typeof spec.field !== 'string' || !spec.field)) continue;
      if (spec.where && typeof spec.where === 'object') continue;
      if (switches && typeof switches === 'object' && !Array.isArray(switches)
        && switches[rollup] === false) continue;
      found.push({ parent, rollup, child: spec.entity, via: spec.via });
    }
  }
  return found;
}

/** 这个视图上有没有一个指名 `child` 的内联子行块。 */
function inlineChildFor(view, child) {
  for (const key of INLINE_CHILD_KEYS) {
    const declared = view?.[key];
    if (!Array.isArray(declared)) continue;
    if (declared.some(entry => (typeof entry === 'string' ? entry : entry?.entity) === child)) return true;
  }
  return false;
}

/**
 * 这个视图建不建父记录。
 *
 * 两种写法都算,而第二种是标定时才发现的:`actions: ["create", …]` 是主流写法(72 份载荷
 * 942 个视图里 486 个),而一个 `type: "EntityForm"` 的视图**不声明 actions** —— 它的种类
 * 本身就是「这是一张录入表单」,`archetype-map.mjs` 的 `TYPE_MAP` 把 `EntityForm` 直接映到
 * `Form`,而 `ViewRenderer.tsx` 的 `case 'Form'` 画的就是 `FormView`。只认 `actions` 的话,
 * 这 23 个视图上的这道门整体静默失效 —— 实测 `frappe-light-c-only-02-budget-r29` 的
 * `PlannedBill` 有一条必需子行集合、有一张 `bill-form`,而判据一个字都没说。
 *
 * 静默失效正是这条缺陷本身的形状,所以两种写法一起认。
 */
function createsRecords(view) {
  const actions = Array.isArray(view?.actions) ? view.actions : [];
  if (actions.includes('create')) return true;
  // 明确说了自己只有别的动作时,不猜它还能建。
  if (actions.length > 0) return false;
  return /(^|[^A-Za-z])Form([^A-Za-z]|$)|Form$/u.test(String(view?.type ?? view?.archetype ?? ''));
}

/**
 * 每一条「建不完整」的记录。
 *
 * `app` 是一份 payload / 编译过的契约(`{entities, views, stateMachines}`,两种形状都认)。
 */
export function compositeCreationProblems(app) {
  const known = new Set(entitiesOf(app).map(entity => entity?.name).filter(name => typeof name === 'string'));
  const problems = [];
  for (const requirement of childRollupRequirements(app)) {
    // 子实体不在这份契约里 —— 「比不出来」一律放行,那是另一道门的事。
    if (!known.has(requirement.child)) continue;
    for (const view of viewsOf(app)) {
      if (!viewEntities(view).includes(requirement.parent)) continue;
      // 建不了的表面上不存在「建得完整不完整」这个问题。
      if (!createsRecords(view)) continue;
      if (inlineChildFor(view, requirement.child)) continue;
      problems.push({
        view: typeof view?.id === 'string' ? view.id : '(unnamed view)',
        parent: requirement.parent,
        child: requirement.child,
        via: requirement.via,
        rollup: requirement.rollup,
        what: 'a record that cannot be advanced without child rows has no surface that creates both at once',
        detail: `\`${requirement.parent}\` declares \`${requirement.rollup}\` as an unfiltered `
          + `rollup over \`${requirement.child}\`, and it has a lifecycle — so the runtime `
          + `refuses to advance a \`${requirement.parent}\` with no \`${requirement.child}\` rows `
          + `(\`emptyRollupProblem\`, on the one transition that leaves the initial state). This `
          + `view creates the parent alone: the reader submits one form, gets a record that `
          + `cannot move, and has to find the second form on the new record's own detail page — `
          + `\`related-records.tsx\` draws that "new \`${requirement.child}\`" button off the `
          + `host row's own \`_createRelated["${requirement.child}.${requirement.via}"]\` grant, `
          + `so it does not exist until the parent does. One business act, two or more form `
          + `submissions, in an order the reader has to discover. Declare an inline child block `
          + `on this view — \`childForms: [{ entity: "${requirement.child}", via: `
          + `"${requirement.via}", columns: [...] }]\` — naming the columns that belong in the `
          + `sub-row table. Nothing is added here: which of the child's columns fit inline, how `
          + `many blank rows to start with, and whether parent and children are written in one `
          + `transaction are three product decisions, and an invented inline block would fail `
          + '`exactFieldProjection`, which holds a rendered surface to its declared columns in '
          + 'both directions.',
      });
    }
  }
  return problems;
}
