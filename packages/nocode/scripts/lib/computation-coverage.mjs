// 「请求要一个**算出来的数**,契约里有没有人算」。
//
// 平台三样都有,而且都到得了浏览器:
//   `rollup`   服务端按指向本行的子行聚合,每次读都重算,不入库因此不会陈旧;
//   `formula`  本行自己列之间的算术,读时算,并且**在新建/编辑表单上边打边预览**;
//   `metrics`  看板上的指标卡,`{ entity, field, aggregate }`,count | sum | average。
// 三个键都过得了契约投影(`open-shell.mjs` 918/1008/617 行),不是死声明。
//
// 缺的只是没人声明,而且是整片没有。在 417 个出厂包上量:
//   - 有金额/数值列的包 **290** 个,其中任何一处声明过 `derived`/`rollup`/`formula` 的
//     只有 **1** 个;
//   - 图表与看板视图里声明 `metrics` / `charts` / `axes` 的:**0** 个;
//   - payload-help 自己记过同一件事的另一面:360 对父子关系散在 142 个包里,只有 6 处在
//     父上写了合计 ——「不是没人想要,是在此之前没法说」。
// 于是产品落地成「只有记录没有计算」:月费批量产生与试算表、批价、欠款报表、十三张量表,
// 编译出来全是 CRUD + 审批状态流转;报表页是 状态分布(count) + 趋势(area,count) 两张
// 通用图,0 个视图带口径。这两句是一份真实评分逐字写下的扣分。
//
// **report-only。** 请求真的只要台账时,不算就是对的 —— 这条不该拦任何东西。
//
// 三处收窄,都是为了不逼出死声明:
//   1. 没有任何可加的数值列时闭嘴。`rollup`/`formula` 都要有列可算,没有列就去发明列,
//      那是这个仓库反复否掉的那种「为过门而改产品」。
//   2. 已经声明过任意一处计算(字段或视图口径)就闭嘴 —— 判据问的是「有没有人算」,
//      不是「算够了没有」;一个数量判据会把它变成刷键。
//   3. 否定句与免责句不是需求。
const COMPUTED = new RegExp([
  '试算|测算|核算|自动计算|自动生成金额|计算(?:金额|费用|工资|薪资|总额|得分|分数|价格)',
  '合计|汇总|累计|结余|余额|差额|欠款|应收|应付|账单|月费|批价|计价|计费|分摊|抽成|提成',
  '计分|评分|总分|得分|量表',
  '入住率|出勤率|完成率|通过率|合格率|增长率|利用率|周转率|达成率|转化率|覆盖率|使用率|占比|百分比',
  '平均|均值|人均|环比|同比|毛利|利润|税额|折扣',
].join('|'), 'u');
// 英文侧一起写。只认中文的家族正则在这个仓库里已经吃过一次亏:英文请求静默落回别处,
// 门从此再没被查过。
const COMPUTED_EN = new RegExp([
  'calculat|comput(?:e|ed|ing)|auto-?total|subtotal|sum of|summed|aggregate',
  'scoring|score of|total score|billing|invoice total|outstanding|balance due|amount due',
  'percentage|ratio|occupancy rate|utilizat|average of|per-?capita|profit|margin',
].join('|'), 'iu');
const OUT_OF_SCOPE = /(不做|不实现|不提供|暂不|后续|二期|三期|不纳入|out of scope|不(?:自动|再|另)?(?:执行|生成|建设|负责|支持|承担|替代))/u;
// 免责句在这个仓库里已经判掉过一整份业务分:「本节仅为背景说明,不作为需求验收项」。
const DISCLAIMED = /(不作为(?:需求)?验收(?:项|标准)|仅为(?:背景)?说明|非本期|不属于本次)/u;
const ADDITIVE = new Set(['currency', 'number', 'integer', 'decimal', 'percent', 'float']);

function viewsOf(app) {
  const views = Array.isArray(app?.views) ? app.views : [];
  // 视图在语料里多数不在顶层而在 `regions` 下 —— 只数顶层会把这个判据读成「全都没声明」,
  // 而这个仓库已经因为同一个形状虚高过一次计数(summaryFields 3.6 倍)。
  const nested = views.flatMap(view => (Array.isArray(view?.regions) ? view.regions : [])
    .flatMap(region => (Array.isArray(region?.views) ? region.views : [])));
  return [...views, ...nested].filter(Boolean);
}

export function computationCoverage(request, payload) {
  const asked = String(request ?? '').split(/\r?\n/u)
    .map(line => line.trim())
    .filter(line => (COMPUTED.test(line) || COMPUTED_EN.test(line))
      && !OUT_OF_SCOPE.test(line) && !DISCLAIMED.test(line));
  if (asked.length === 0) return null;
  const app = payload?.app ?? payload ?? {};
  const entities = Array.isArray(app.entities) ? app.entities : [];
  const fields = entities.flatMap(entity => (Array.isArray(entity?.fields) ? entity.fields : [])
    .map(field => ({ entity: entity?.name, ...field })));
  const computed = fields.filter(field => field?.derived === true || field?.rollup || field?.formula);
  const views = viewsOf(app);
  const metricViews = views.filter(view => Array.isArray(view?.metrics) && view.metrics.length > 0);
  // 键名照 `chart-view.tsx` 的 `declaredAxes` 与 `open-shell.mjs` 的投影读:`xField` /
  // `yField` / `aggregate`,**不是** `axes: { x, y }`。第一版按 `axes` 找,于是一份写对了的
  // 声明反而不被认作已答,而 `fix` 里给的还是那个不存在的键 —— 这个仓库把这类叫「证不出来
  // 的判据键」,它比不做还坏:它会把作者往死键上带。
  const axedCharts = views.filter(view => Array.isArray(view?.charts)
    && view.charts.some(chart => chart?.xField || chart?.yField || chart?.aggregate));
  // 可加的列在哪几张表上 —— 建议要落到表名上,「去声明一个 rollup」是句空话。
  const carriers = [...new Set(fields
    .filter(field => ADDITIVE.has(String(field?.type)))
    .map(field => field.entity)
    .filter(Boolean))];
  return {
    asked, computed: computed.length, metricViews: metricViews.length, axedCharts: axedCharts.length, carriers,
  };
}

export function computationGapFinding(request, payload) {
  const coverage = computationCoverage(request, payload);
  if (!coverage) return null;
  if (coverage.computed > 0 || coverage.metricViews > 0 || coverage.axedCharts > 0) return null;
  if (coverage.carriers.length === 0) return null;
  return {
    severity: 'warn',
    code: 'NOCODE_COMPUTATION_UNDECLARED',
    detail: `请求有 ${coverage.asked.length} 句要的是一个**算出来的数**（试算 / 合计 / 欠款 / 计分 / 率），`
      + '而这份 payload 里没有任何一列声明 `rollup` 或 `formula`，也没有任何视图声明 `metrics` '
      + '或图表口径 `charts[].xField` / `yField`。落地形态会是 CRUD + 状态流转：数能录进去，但没有一处把它算出来。'
      + `可加的数值列在这些实体上：${coverage.carriers.slice(0, 8).join(' / ')}。`,
    asked: coverage.asked.slice(0, 6),
    ...(coverage.asked.length > 6 ? { andMore: coverage.asked.length - 6 } : {}),
    fix: '按这个数从哪来选一种写法：'
      + '**子行聚合**（合计 / 应收 / 欠款 / 总营收）写在父实体上——`{ "name": "totalAmount", '
      + '"type": "currency", "derived": true, "rollup": { "entity": "<子实体>", "via": "<子实体上指向本表的关系列>", '
      + '"aggregate": "sum", "field": "amount" } }`，`aggregate` 取 sum | count | average | min | max，'
      + '加 `where: { field, notIn: [...] }` 说明哪些子行算数（取消的那张单不该还计进总营收）。'
      + '**本行自己的列之间**（余额 = 预算 − 已花、使用率 = 已花 ÷ 预算、量表总分 = 各项相加）写 '
      + '`{ "name": "remaining", "type": "currency", "derived": true, "formula": "amount - spent" }`——'
      + '它还会在新建/编辑表单上边打边预览。**页面上的指标卡**写在视图上：'
      + '`"metrics": [{ "entity": "Bed", "aggregate": "count", "label": "床位数" }]`——'
      + '不写 `aggregate` 就是 count，`sum` / `average` 才读 `field`。'
      + '图表要按金额而不是条数出图时，给 `charts[]` 写 '
      + '`{ "title": "月度缴费", "entity": "Payment", "xField": "paidAt", "yField": "amount", "aggregate": "sum" }`'
      + '——维度与度量是 `charts[]` 元素自己的两个键，没有第二层嵌套。',
    doNot: '不要用「新建一张记录表来存合计」顶替 rollup：存下来的合计会在子行改动后陈旧，而 rollup 每次读都重算。'
      + '也不要为了满足这条去发明一个没人要的数值列——请求真的只要台账时，这条是 report-only，不算就是对的。'
      + '另外 `rollup` 需要子实体上有一列指向本表的关系（`via`）：没有关系就没有子行可聚合，'
      + '那要先把那一列声明成 `relation`。',
  };
}
