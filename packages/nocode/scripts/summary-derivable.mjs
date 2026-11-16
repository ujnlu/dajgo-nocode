/**
 * 一个汇总数,读者能不能在同一页上自己把它算一遍。
 *
 * 实测现象:一张台账视图顶上印着一个合计,而那一页可见的列里既没有对手方、也没有状态、更没有
 * 那条被求和的金额列本身。读者看见「结算总额 ¥217,899」,但页面上没有任何一行能加出这个数 ——
 * 于是那条要求只能记成 unverified,而 unverified 与没做同分(D1.5 拿 0.3)。
 *
 * 这不是「数字算错了」。数字是对的:服务端按声明的 aggregate 在整个实体上算,算得准。坏的是
 * **可核对性**:一个读者无法核对的合计,和一个编出来的合计在评审席上是同一个东西,而且更难发现
 * —— 数字错了会有人算出不一致,数字对但无从下手时没有任何一条断言会红。
 *
 * ---------------------------------------------------------------------------------------
 * 判据:声明了 `sum` / `average` 且指名了 `field` 的汇总,它那条 `field` 必须出现在**同一页**
 * 某一个节点的可见投影里(`columns` / `summaryFields` / `fields` / `inlineFields`)。
 *
 * 为什么只问 sum 和 average,这一档是可推导的而不是挑的:
 *
 *   - `business/types.ts` 第 406 行把这件事写成了契约本身的话 —— 「`field` is present only
 *     for `sum` and `average`」。一条 `count` 根本没有 `field`:它数的是行,不读任何一列
 *     (`dashboard-summary.tsx` 的 `MetricTile` 里 count 那一支读 `records.length`)。所以
 *     对 count 问「你依赖的列在不在」问的是一个不存在的依赖。
 *   - `min` / `max` 落在中间,不收。一个 min 是「这些行里最小的那一个」,读者看见那一列就能
 *     指着某一行说「是它」—— 它的可核对性由那一行自己承担,不需要整页的行都在。而 sum 和
 *     average 是把**每一行**都读进去的,少一行答案就变,所以只有它们要求「那一列在页面上」。
 *
 * 语料把这两档的比例摆得很清楚(417 个包 4971 页,628 条 stat/metric 声明):
 *   count 514 条(`count` 244 + `metrics[].count` 270)—— 一条 `field` 都没有,全部不问;
 *   sum/average 114 条(`sum` 49 + `m:sum` 34 + `average` 17 + `m:average` 14)—— 全部要问。
 *
 * 「同一页」的边界也是从渲染器推的,不是按 JSON 的嵌套层级拍的:`dashboard-view.tsx` 第 881 行
 * 那一支把 `MetricTiles` 和 `dashboardTables` 解出来的每一张 `EntityListView` 画在**同一个**
 * `ViewRoot` 里 —— 数字在上、表在下,一次滚动之内。`CompositeView` 的 `children` 同理。所以
 * 页内任何一个节点的可见列都算「同页可见」,而跨页的不算:读者要为了核对一个数去翻另一张页面时,
 * 这个合计就已经不是自解释的了。
 *
 * ---------------------------------------------------------------------------------------
 * 语料标定 —— `assets/manus-web-dev/IndustryPacks/*​/*​/app-definition.json` 全部 **417** 个包:
 *
 *   声明了 sum/average 且指名 field 的汇总    114 条
 *   其中那条 field 同页不可见                  64 条 = **56.1%**
 *
 * 命中率过半,而且命中的形状正是实测那一条:`funeral-service-operations` 的
 * `funeral-command-center` 印「结算金额 sum(amount)」,同页可见列是
 * `caseNo/deceasedName/familyContact/phone/serviceLevel/status/requestNo/serviceCase` ——
 * 服务案件的列齐了,被求和的 `Settlement.amount` 一列都没有。`restaurant-management` 的
 * `restaurant-hub` 印「营业额 sum(totalAmount)」和「平均客单价 average(totalAmount)」,
 * 同页可见的是订货与预订那两张表的列,`Order.totalAmount` 不在其中。
 *
 * 这条判据不会把「汇总在自己实体的列表页上」误报成缺陷:那 50 条不报的里就有 8 张
 * `aggregations` 台账(`payment-ledger` / `fine-ledger` / `subsidy-ledger` …),它们每一张都把
 * 被求和那一列写在自己的 `columns` 里 —— 声明得对的样子长这样,而这道门要的就是这个样子。
 *
 * ---------------------------------------------------------------------------------------
 * 为什么只报不补。
 *
 * 补一列要替作者决定**这一页是关于什么的**。`funeral-command-center` 那一页现在列的是服务案件,
 * 把 `Settlement.amount` 塞进去有两种改法:给那张案件表加一列(可是 `amount` 不是它的字段,
 * 要跨实体取值),或者在页面下面再挂一张结算表(那是加一个 `dashboardTables` 条目,等于替作者
 * 决定这一页多一节)。两种都是产品决定,不是排版决定。而 `exactFieldProjection` 会按声明的
 * `columns` 逐列核对渲染结果,凭空加一列的后果是那张表**整张**报红 —— 自动补在这里不只是越界,
 * 是会把一条可核对性的债换成一条渲染断言的红。
 *
 * 所以这里报的是一道题,答案写在 payload 里:要么把那条 field 加进同页某张表的 `columns`,
 * 要么把持有它的实体加进这一页的 `dashboardTables`,要么把这个汇总搬到那个实体自己的列表页上。
 */

/** 汇总把每一行都读进去的那一档 —— 只有这一档要求「被读的那一列在页面上」。见上。 */
const ROW_WISE_AGGREGATES = new Set(['sum', 'average', 'avg']);

/**
 * 一个节点在页面上真的印出来的那些列名。
 *
 * 四个键,都是渲染器认的:`columns` 是表格的投影(`entity-list-view.tsx` 的 `columnFields`),
 * `summaryFields` 是卡片领读的那几行(同文件 `declaredCardSummary`),`fields` 是表单/详情那一侧,
 * `inlineFields` 是行内可编辑的那几列。四者都会把值印到读者眼前,所以四者都算「可见」。
 *
 * `columns: 3` 这种数字形态直接跳过 —— `CatalogView` 用它表示栅格列数,那不是字段名。
 */
export function visibleFieldNames(node) {
  const out = new Set();
  for (const key of ['columns', 'summaryFields', 'fields', 'inlineFields']) {
    const declared = node?.[key];
    if (!Array.isArray(declared)) continue;
    for (const entry of declared) {
      const name = typeof entry === 'string' ? entry : (entry?.field ?? entry?.name);
      if (typeof name === 'string' && name.trim() !== '') out.add(name.trim());
    }
  }
  return out;
}

/** 页面里的每一个视图节点 —— 顶层那一个,加上渲染器会画进同一个 `ViewRoot` 的那些。 */
export function pageNodes(view) {
  const out = [];
  const walk = node => {
    if (!node || typeof node !== 'object') return;
    if (Array.isArray(node)) {
      for (const item of node) walk(item);
      return;
    }
    if (node.type) out.push(node);
    // `inline` 是 `CompositeView` 包 children 的那层壳,其余几个是同族的分节键。
    for (const key of ['children', 'inline', 'views', 'sections', 'tabs', 'panels']) {
      if (node[key]) walk(node[key]);
    }
  };
  walk(view);
  return out;
}

/** 一个节点声明的汇总 —— `stats` 与 `metrics` 是同一件事的两种写法。 */
function declaredSummaries(node) {
  return [
    ...(Array.isArray(node?.stats) ? node.stats : []),
    ...(Array.isArray(node?.metrics) ? node.metrics : []),
  ];
}

/**
 * 汇总数能不能从同页可见行推出来。
 *
 * `views` 是一个产品的顶层视图数组(`app.views`)。每一个顶层视图算一页 —— 那正是读者一次看到
 * 的东西,也正是 `ViewRoot` 的边界。
 */
export function summaryDerivabilityProblems(views) {
  const problems = [];
  for (const page of (Array.isArray(views) ? views : [])) {
    const nodes = pageNodes(page);
    if (nodes.length === 0) continue;
    // 同页可见列取并集:数字在上、表在下时,那张表的列就是这个数字的核对依据。
    const visible = new Set();
    for (const node of nodes) for (const name of visibleFieldNames(node)) visible.add(name);
    for (const node of nodes) {
      for (const summary of declaredSummaries(node)) {
        const aggregate = String(summary?.aggregation ?? summary?.aggregate ?? '').toLowerCase();
        if (!ROW_WISE_AGGREGATES.has(aggregate)) continue;
        const field = typeof summary?.field === 'string' ? summary.field.trim() : '';
        if (field === '') continue;
        if (visible.has(field)) continue;
        const subject = summary?.entity ?? node?.entity ?? 'the declared entity';
        const label = String(summary?.label ?? field);
        problems.push({
          view: page?.id ?? node?.id ?? '(unnamed view)',
          field,
          aggregate,
          what: 'the summary figure cannot be checked against anything visible on its own page',
          detail: `\`${label}\` is declared as ${aggregate} over \`${subject}.${field}\`, and `
            + `\`${field}\` appears in no \`columns\`, \`summaryFields\`, \`fields\` or `
            + `\`inlineFields\` on this page — the ${visible.size} visible column(s) here are `
            + `${[...visible].slice(0, 8).join(', ')}${visible.size > 8 ? ', …' : ''}. A `
            + `${aggregate} reads *every* row, so a reader who cannot see that column cannot add `
            + 'the rows up and arrive at the figure; the requirement is then recorded unverified '
            + '— which scores the same as unbuilt. `count` is exempt because it reads rows '
            + 'rather than a column, and `min`/`max` because they point at one row the reader '
            + 'can single out. Three ways to answer, all of them the author\'s call: put '
            + `\`${field}\` in the \`columns\` of a list on this page, add \`${subject}\` to this `
            + `page's \`dashboardTables\` so its own list renders under the figures, or move the `
            + 'summary onto that entity\'s own list View. Nothing is added here: a column this '
            + 'gate invented would be a product decision, and `exactFieldProjection` holds a '
            + 'rendered EntityList to its declared columns in both directions, so an invented '
            + 'one fails the whole table it was added to.',
        });
      }
    }
  }
  return problems;
}
