// 结构上蕴含、声明里没有的那几样能力。
//
// R13 的 A/B 双跑给出这条断口的形状。五道题的授权 pack 里,四道各只带 **1 个或 2 个**
// 声明键(`category|colorField|compactFields|formula|rollup|lookupField`),而字段最多的
// 那道题带 61 个字段、**1 个**声明键;唯一一道过了 0.6 的题带 48 个。R12-B 在 416 个出厂
// pack 上量到同一件事:360 对「子实体持有指向父的关系 + 自带数值列」的结构分布在 142 个
// pack 里,只有 6 个 pack 在父上声明了合计。
//
// 结构遍地都是,声明没人写。而声明缺席从来不表现为报错 —— 它表现为渲染器退回一个猜测器:
// 摘要行按 `summaryCategoryOf` 的类目轮转去猜哪三列要紧,看板列头按声明下标取色,一列本该
// 是合计的数字干脆不存在。每一处都编译得过、每一道静态门都是绿的。
//
// ## 判据的输入集(这是这个模块的全部纪律)
//
// 只有四样东西,逐条列在这里,因为它就是这个模块允许读的**全集**:
//
//   1. 字段的 `type`
//   2. 字段有没有 `options` / `transitions`,以及 `options` 上有没有 `category`
//   3. 关系边的方向(`relationEntity`,或顶层 `relationships` 的 source→target)
//   4. 视图的分组列(`stateField` / `groupBy` / `categoryField`)与 `colorField`
//
// **不读字段名,不读标签,不读中文,不读业务词。** 名字在这里只有一个用途:当标识 —— 报出来
// 给人看,以及跟声明自己写下的引用(`rollup.entity` / `rollup.via`、视图的分组列名)对齐。
// 它永远不做证据。仓库里已经有 11 个读名字的猜测器(`summaryFieldsFor` 的类型排序、
// `categoricalStyle` 的声明序取色、`AUTHORITY_FIELD_NAME` 的五词英文白名单、
// `landing-plan.ts` 的七正则加 20 词白名单……),这里不长第 12 个。
// `structural-declaration-gap.test.mjs` 把这条钉成断言:源文里不许有中文、不许有金额/日期/
// 状态类英文词表、不许对 `name` 做正则或子串匹配,并且把一份域里所有名字换成随机串之后,
// 报出来的必须逐位相同。
//
// ## 语料标定(417 个出厂 pack,`assets/manus-web-dev/IndustryPacks/*/*/`)
//
// 一道在 416 个 pack 上报出上千条的门等于没有门,没人会读。所以每条判据的门槛都是往下压过
// 的,压到只剩「渲染器真的会因此丢掉信息」那个形状。压之前和压之后:
//
//   判据            朴素门槛                 → 落地门槛
//   rollup        378 条 / 148 包 (35%)     → 132 条 /  48 包 (12%)  子实体限 currency 或 ≥4 数字
//   formula       100 条 /  64 包 (15%)     → 100 条 /  64 包 (15%)  一对日期 + 全实体无 formula
//   category     1603 条 / 385 包 (92%)     →  16 条 /   5 包 ( 1%)  限声明过 transitions 的列
//   colorField    399 条 / 195 包 (47%)     → 115 条 /  73 包 (18%)  限选项也没有 category
//   compactFields 1217 条 / 319 包 (76%)    → 不做这条判据(见下)
//
// 合起来:**363 条散在 138 个包(33%),67% 的包一条都不报**,平均每包 0.87 条。最吵的一个
// 包 36 条 —— 那是 `smart-eldercare-platform`,同一个包也是 `moduleShapedLabels` 那条判据在
// 语料上唯一的重灾区(25/78 个实体的标签是模块名),所以它吵不是因为门松,是因为那个包本身
// 就是这么写坏的。
//
// `colorField` 那条落到 18% 而不是更低,是因为它认三种分组键:115 条里 `categoryField` 占
// 75 条、`stateField` 占 40 条。只认看板那一种会漏掉四分之三 —— 分布视图按枚举列分组时,
// 列头取色同样只能按下标。
//
// `compactFields` 那条被**放弃**了,而这是一个判断,不是遗漏:门槛无论怎么压都停在 58%
// (851 条 / 241 包)。原因是结构性的 —— 渲染器的 `rankedSummaryFields` 默认只坐 3 格,
// 而语料里绝大多数实体都超过 4 个候选列,所以「候选超过名额」是整个语料的常态,不是缺陷。
// 一条对 76% 的语料出声的判据说的不是「这里少了声明」,是「这个默认值就是这么设计的」。
// 真正该被点名的是那 196 个**声明了** `compactFields` 的包与其余的差别,而那个差别读不出
// 结构来 —— 它是作者对「这张表哪三列最要紧」的判断。所以这一条留给人,不留给门。
const MONEY_TYPES = new Set(['currency', 'money']);
// 一列数字可以是排序号、版本号、评分,那不蕴含任何合计。**四列**数字并排放在一张指向父的
// 明细上,这张表就是在计量了 —— 门槛的来处见下面 `declarationGaps` 里那段标定。
const COUNT_TYPES = new Set(['number', 'percent', 'decimal', 'float', 'integer']);
const MEASURE_FLOOR = 4;
const DATE_TYPES = new Set(['date', 'datetime', 'timestamp']);
// 视图声明分组列的三种拼法。语料里看板走 `stateField`(393 个 KanbanBoard),另外两个是
// schema 上同义的键;只认一种就等于在另外两种上瞎。
const GROUP_KEYS = ['stateField', 'groupBy', 'categoryField'];

const entitiesOf = domain => (Array.isArray(domain?.entities) ? domain.entities : [])
  .filter(entity => entity && typeof entity === 'object' && entity.name);

const fieldsOf = entity => (Array.isArray(entity?.fields) ? entity.fields : [])
  .filter(field => field && typeof field === 'object');

const optionsOf = field => (Array.isArray(field?.options) ? field.options : []);

const hasCategory = field => optionsOf(field)
  .some(option => option && typeof option === 'object'
    && String(option.category ?? '').trim() !== '');

const declaresTransitions = field => Array.isArray(field?.transitions)
  && field.transitions.length > 0;

const typeOf = field => String(field?.type ?? '').toLowerCase();

/**
 * 这份域的关系图,一条边一个 `{ child, via, parent }`。
 *
 * 两种写法合成一张图,因为语料里两种都用:R13 那五份授权域走顶层 `relationships`
 * (`sourceEntity` / `sourceField` / `targetEntity`),416 个出厂 pack 走字段上的
 * `relationEntity`(928 个字段)。只认一种就在一半语料上什么都判不出来 —— 而这正是
 * 「同一件事两份表达」在这个仓库翻过四次的那个形状,所以边的定义只在这里说一次。
 *
 * 方向就是声明写下的方向:持有关系字段的那一端是 `child`,被指向的是 `parent`。基数不用猜
 * —— 一个 `relation` 字段在一行上放一个目标,所以边天然是「多指一」。
 */
export function relationEdges(domain) {
  const known = new Set(entitiesOf(domain).map(entity => entity.name));
  const edges = [];
  const seen = new Set();
  const add = (child, via, parent) => {
    if (!known.has(child) || !known.has(parent)) return;
    const key = `${child}\u0000${via}\u0000${parent}`;
    if (seen.has(key)) return;
    seen.add(key);
    edges.push({ child, via, parent });
  };
  for (const entity of entitiesOf(domain)) {
    for (const field of fieldsOf(entity)) {
      if (typeOf(field) !== 'relation') continue;
      const parent = String(field.relationEntity ?? '').trim();
      if (parent) add(entity.name, String(field.name ?? ''), parent);
    }
  }
  const declared = Array.isArray(domain?.relationships) ? domain.relationships : [];
  for (const edge of declared) {
    if (!edge || typeof edge !== 'object') continue;
    add(
      String(edge.sourceEntity ?? '').trim(),
      String(edge.sourceField ?? '').trim(),
      String(edge.targetEntity ?? '').trim(),
    );
  }
  return edges;
}

// 父上这条 `rollup` 是不是就长在这条边上。
//
// 按**边**问,不按 pack 问,也不按实体问。这个区别是 R9 丢掉一个 major 的原因:那次一道门
// 问的是「这份契约在哪里声明过 scope 吗」,答案是「有」,而出事的那个实体一条都没有。
// 一个 `rollup` 声明自己从哪个实体、经哪个字段聚上来(`entity` / `via`),所以对得上就是
// 对上了这一条边,对不上的边照旧算缺。`via` 省略时按实体对齐 —— 声明没说到那一层,判据也
// 不替它补一层。
function rollupCoversEdge(field, edge) {
  const rollup = field?.rollup;
  if (!rollup || typeof rollup !== 'object') return false;
  if (String(rollup.entity ?? '').trim() !== edge.child) return false;
  const via = String(rollup.via ?? '').trim();
  return via === '' || via === edge.via;
}

const hasFormula = entity => fieldsOf(entity)
  .some(field => String(field?.formula ?? field?.formulaExpression ?? '').trim() !== ''
    || typeOf(field) === 'formula');

/**
 * 结构上蕴含、声明里没有的那些能力,一条一个。
 *
 * 每条带三样东西:哪个实体(`entity`)、缺哪个声明键(`declaration`)、结构上凭什么这么判
 * (`because`)。第三样是这道门能不能被人用起来的关键 —— 「少个 rollup」没法动手,
 * 「这条边的子实体有 4 个 currency 列,而父上没有 rollup 读它们」可以。
 *
 * `because` 是一句只由结构词构成的话:类型名、键名、计数。它不含也不可能含业务词,因为这个
 * 模块从来没读到过业务词。
 */
export function declarationGaps(domain) {
  const entities = entitiesOf(domain);
  const byName = new Map(entities.map(entity => [entity.name, entity]));
  const gaps = [];

  // 1) 子实体有关系边指向父,且自带计量列,而父上没有对应 `rollup` → 父少一个合计。
  //
  // 「计量列」是两种形状里的任意一种,而这个门槛是语料压出来的:
  //   - 一个 `currency` 列就够。作者亲手声明过「这一列是钱」,钱在父子结构上蕴含合计。
  //   - 或者 **4 个以上**普通数字列。一列数字可以是排序号、版本号、评分,那什么都不蕴含;
  //     四列数字并排放在一张指向父的明细上,这张表就是在计量。
  //
  // 压之前和压之后(417 个出厂 pack):放宽到「任意一个数值列」是 378 条 / 148 包(35%),
  // 因为「子实体带个数字」是几乎所有明细表的常态;只认 `currency` 是 119 条 / 45 包(11%),
  // 但它漏掉 R13 那道 61 字段的题——那张明细的四个计量列声明成 `number` 而不是 `currency`。
  // 门槛取到 `currency` 或 4 个数字后是 123 条 / 48 包(12%):比只认 `currency` 多 4 个包,
  // 而它把那道题接住了。中间几档量过:2 个数字是 26%,3 个是 15%,都比它吵。
  for (const edge of relationEdges(domain)) {
    const child = byName.get(edge.child);
    const parent = byName.get(edge.parent);
    if (!child || !parent) continue;
    const fields = fieldsOf(child);
    const money = fields.filter(field => MONEY_TYPES.has(typeOf(field)));
    const counts = fields.filter(field => COUNT_TYPES.has(typeOf(field)));
    if (money.length === 0 && counts.length < MEASURE_FLOOR) continue;
    if (fieldsOf(parent).some(field => rollupCoversEdge(field, edge))) continue;
    const measures = money.length > 0 ? money : counts;
    gaps.push({
      entity: parent.name,
      from: child.name,
      via: edge.via,
      declaration: 'rollup',
      because: `${measures.length} ${money.length > 0 ? 'currency' : 'numeric'} field(s) on the `
        + 'child of this relation edge, and no rollup on the parent reads them',
      measures: measures.map(field => field.name),
    });
  }

  for (const entity of entities) {
    const fields = fieldsOf(entity);

    // 2) 同一实体上有两个 `date` 类型字段,而没有任何 `formula` 用到它们 → 少一条工期。
    //
    // 门槛是「整个实体上一条 `formula` 都没有」,不是「没有 formula 引用这两列」。两者的
    // 差别是要不要解析表达式,而解析表达式就要开始认字段名 —— 而且一条引用了其中一列的
    // formula 已经证明作者在这些列上做过派生的判断,那这条门就没有话可说了。
    const dates = fields.filter(field => DATE_TYPES.has(typeOf(field)));
    if (dates.length >= 2 && !hasFormula(entity)) {
      gaps.push({
        entity: entity.name,
        declaration: 'formula',
        because: `${dates.length} date field(s) on one entity and no formula anywhere on it`,
        dates: dates.map(field => field.name),
      });
    }

    // 3) 某字段有 `options`,而这些选项不带 `category` → 极性未声明,渲染器只能退回猜。
    //
    // 门槛是「这一列还声明了 `transitions`」。语料上带 `options` 的列有 2486 个(92% 的包
    // 至少一个),对它们全体出声就是对整个语料出声 —— 因为一个下拉框的取值本来就常常没有
    // 极性(城市、型号、部门,它们不是「好」也不是「坏」)。而声明了 `transitions` 的列是
    // 作者亲手说过它有**生命周期**的:一条能从 A 走到 B 的列,它的取值必然落在生命周期的
    // 某一头,而落在哪一头只有作者知道。882 个字段声明了 transitions,其中不带 category 的
    // 只有 16 个 / 5 包(1%)—— 剩下的作者已经写了,所以这条门槛的对错是被语料自己证过的。
    for (const field of fields) {
      if (optionsOf(field).length === 0) continue;
      if (!declaresTransitions(field)) continue;
      if (hasCategory(field)) continue;
      gaps.push({
        entity: entity.name,
        field: field.name,
        declaration: 'category',
        because: `${optionsOf(field).length} option(s) and a declared transition graph, and `
          + 'not one option carries a category',
      });
    }
  }

  // 4) 视图按某枚举列分组,而该实体没有取色依据 → 列头取色只能按下标。
  //
  // 两个键里补任意一个都算答过:视图上的 `colorField`,或者分组列自己的 `option.category`。
  // 后者已经够渲染器取色,所以再催前者就是催同一件事两遍。语料上分组而无 `colorField` 的
  // 视图有 399 个(47% 的包),其中分组列连 `category` 也没有的是 40 个 / 15 包(4%)。
  const views = Array.isArray(domain?.views) ? domain.views : [];
  for (const view of views) {
    if (!view || typeof view !== 'object') continue;
    const grouped = GROUP_KEYS
      .map(key => String(view[key] ?? '').trim())
      .find(value => value !== '');
    if (!grouped) continue;
    if (String(view.colorField ?? '').trim() !== '') continue;
    const entity = byName.get(String(view.entity ?? '').trim());
    if (!entity) continue;
    const field = fieldsOf(entity).find(item => String(item.name ?? '') === grouped);
    if (!field || optionsOf(field).length === 0) continue;
    if (hasCategory(field)) continue;
    gaps.push({
      entity: entity.name,
      view: String(view.id ?? ''),
      field: grouped,
      declaration: 'colorField',
      because: 'this view groups by a closed-value field, and neither the view declares a '
        + "colorField nor do that field's options carry a category",
    });
  }

  return gaps;
}
