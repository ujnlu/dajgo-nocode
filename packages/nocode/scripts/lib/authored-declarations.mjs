// 授权期把结构上已经确定的声明写出来。
//
// ## 为什么这个模块存在
//
// R13 的 A/B 双跑量到一个 0.000:R10/R11/R12 三轮全在修消费端(渲染器认不认得声明),而
// 渲染器早就比契约聪明 —— 它认得声明、认得极性、认得日历上限,只是没人告诉它。输入是空集,
// 能力再强也乘出 0。授权产物对 417 个出厂包,按占字段总数的比例:
//
//   键                    417 出厂            R13-B 授权
//   options               22.0%               7.4%
//   options[].category     7.8%               2.3%
//   transitions            7.8%               3.6%
//   视图 colorField        87 个               **0 个**
//
// 最差那道题(frappe-complex-03,0.046)是 9 个实体、40 个字段、全域**1 个**带 options 的
// 字段。枚举少 ⇒ 状态机少 ⇒ 看板/状态视图少 ⇒ D1/D2/D6 一起掉。
//
// ## 判据的输入集(这个模块的全部纪律)
//
// 只有结构:字段的 `type`、有没有 `options`/`transitions`、转移图的顶点与出入度、
// 视图的分组键(`stateField`/`groupBy`/`categoryField`)、date 列的**计数**。
//
// **不读字段名,不读标签,不读中文,不读业务词,不对名字做正则。** 名字在这里只有一个用途:
// 当标识 —— 报出来给人看,以及跟视图自己写下的分组列名对齐。它永远不做证据。仓库里已经有
// 11 个读名字的猜测器(`summaryFieldsFor` 的类型排序、`categoricalStyle` 的声明序取色、
// `AUTHORITY_FIELD_NAME` 的五词英文白名单、`landing-plan.ts` 的七正则加 20 词白名单……),
// 这里不长第 12 个。`authored-declarations.test.mjs` 把这条钉成**行为**断言:把域里所有
// 名字打乱成 `q7x`/`f0b`,产出必须逐位不变。源码断言可以被绕过,行为断言不行。
//
// ## 关于极性:为什么这个模块**不推**极性
//
// R15-PLAN 给了两条路,并要求「先量再决定」。量的结果(417 个出厂包,866 个同时带
// `options[].category` 与 `transitions` 的字段,3561 条 `category` 标注):
//
//   只读结构的推导(出入度 / 终态 / terminalType / 最长路径位置)
//     逐标注准确率          90.7%   (3229/3561)
//     逐类:open 80.9% / active 98.1% / done 91.0% / cancelled 85.8%
//     终态二分 done vs cancelled  97.3%
//     **逐字段全对率(单链图)   89.6%   (206/230)**
//
// 逐字段全对率才是该看的那个数,因为渲染器按字段取色:一个字段里错一格,那张看板就有一列
// 是错的颜色 —— 而**半张着色正确的看板比不着色更糟**,它看起来是对的。89.6% 意味着十个
// 状态机里有一个至少错一格,远在 95% 门槛之下。
//
// 加一道门槛(单链 ∧ 无孤立态 ∧ 终态自带 `terminalType`)能把逐字段全对率抬到 95.7%,
// 但覆盖只剩 24.4%(211/866)。而决定性的一条:**授权路径产出的 `transitions` 里
// `terminalType` 恒为 0 个**(`prd-payload.mjs` / `prd-prose.mjs` / `prd-draft.mjs` 里
// 这个键一次都没出现过),所以这道门槛在自己的输出上覆盖 **0%** —— 路 1 在这里是自证空集。
//
// R15-PLAN 点名的实测反例正是它会答错的形状:`待处理→已交付→已取消`,终态 `已取消` 入度 1,
// 「终态即 done」把取消染成绿色。这不是边角:它就是最差那道题的真实产物。
//
// 所以这个模块走**路 2** —— 不推,但保证**一旦作者写了,`category` 能一路活到契约**,
// 没写就报一条 finding 点名到字段。极性的门在 Lane B(把 finding 升成 block),
// 这里只保证直通与出声。
const OPEN_TEXT = new Set(['text', 'longtext', 'richtext', 'textarea', 'markdown']);
const DATE_TYPES = new Set(['date', 'datetime', 'timestamp']);
// 视图声明分组列的三种拼法,与 `structural-declaration.mjs` 的 `GROUP_KEYS` 同集:语料里
// 看板走 `stateField`,另外两个是 schema 上同义的键。只认一种就等于在另外两种上瞎。
const GROUP_KEYS = ['stateField', 'groupBy', 'categoryField'];

const entitiesOf = domain => (Array.isArray(domain?.entities) ? domain.entities : [])
  .filter(entity => entity && typeof entity === 'object' && entity.name);

const fieldsOf = entity => (Array.isArray(entity?.fields) ? entity.fields : [])
  .filter(field => field && typeof field === 'object');

const optionsOf = field => (Array.isArray(field?.options) ? field.options : [])
  .filter(option => option && typeof option === 'object');

const transitionsOf = field => (Array.isArray(field?.transitions) ? field.transitions : [])
  .filter(transition => transition && typeof transition === 'object');

const typeOf = field => String(field?.type ?? '').toLowerCase();

const nameOf = field => String(field?.name ?? '').trim();

const hasFormula = entity => fieldsOf(entity)
  .some(field => String(field?.formula ?? field?.formulaExpression ?? '').trim() !== ''
    || typeOf(field) === 'formula');

/**
 * 一个字段的闭值集,当结构已经把它定下来的时候。
 *
 * 只有一个来源:**转移图的顶点**。一条 `transitions` 是作者亲手写下的「这一列能从 A 走到
 * B」,那么 A 和 B 就在取值集里 —— 这不是推断,是把已经写下的东西读出来。`options` 上没有
 * 而 `transitions` 提到的状态要补齐,否则 forge 自己的 `extend` 会以「transitions 经过 X,
 * 而 X 不在它的 options 里」拒掉整个字段。
 *
 * 顺序是**转移图的拓扑顺序**,而拓扑顺序在这里不是猜:一条边 `from→to` 就是「from 在 to
 * 之前」,这是边自己声明的方向。声明序在同层内保持稳定(先出现的先排),所以同一份输入总是
 * 得到同一份输出。
 */
export function closedValueFields(domain) {
  const found = [];
  for (const entity of entitiesOf(domain)) {
    for (const field of fieldsOf(entity)) {
      const transitions = transitionsOf(field);
      const declared = optionsOf(field).map(option => String(option.value ?? '')).filter(Boolean);
      // 一列已经带了 `options` 而没有 `transitions` 也算闭值 —— 它的取值集是作者自己列的。
      // 这条不是为了补状态机,是为了给 `label` 兜底:出厂包在 22.0% 的字段上写 `options`,
      // 而一个不带 `label` 的选项会让下拉框和看板列头印出机器标识,而不是一句给人读的话。
      if (transitions.length === 0 && declared.length === 0) continue;
      const seen = new Set(declared);
      const values = [...declared];
      // 边声明的顺序:`from` 先于 `to`。已经在 options 里的不动位置 —— 作者写下的顺序
      // 是作者的判断;只有 options 里没有的才按边的方向追加。
      for (const transition of transitions) {
        for (const endpoint of [transition.from, transition.to]) {
          const value = String(endpoint ?? '').trim();
          if (!value || seen.has(value)) continue;
          seen.add(value);
          values.push(value);
        }
      }
      if (values.length === 0) continue;
      found.push({ entity: entity.name, field: nameOf(field), values });
    }
  }
  return found;
}

/**
 * 每个视图的 `colorField`,当它**已经在按某个闭值列分组**的时候。
 *
 * 这是四件事里唯一**零猜测**的一件:不是推断哪一列该取色,是把视图自己已经在用的那个字段名
 * 写下来。出厂 87 个、授权 0 个 —— 而缺席的后果不是报错,是 `categoricalStyle` 退回按声明
 * 下标取色,于是同一个状态在看板和列表里是两个颜色。
 *
 * 三个前提,少一个就不写:
 *   1. 视图声明了分组列(三种拼法任一)
 *   2. 视图自己还没有 `colorField` —— 作者写过的不覆盖
 *   3. 分组列是闭值列(有 `options`) —— 否则按它取色没有色板可取
 */
export function viewColorFields(domain) {
  const byName = new Map(entitiesOf(domain).map(entity => [entity.name, entity]));
  const views = Array.isArray(domain?.views) ? domain.views : [];
  const found = [];
  for (const view of views) {
    if (!view || typeof view !== 'object') continue;
    if (String(view.colorField ?? '').trim() !== '') continue;
    const grouped = GROUP_KEYS
      .map(key => String(view[key] ?? '').trim())
      .find(value => value !== '');
    if (!grouped) continue;
    const entity = byName.get(String(view.entity ?? '').trim());
    if (!entity) continue;
    const field = fieldsOf(entity).find(item => nameOf(item) === grouped);
    if (!field) continue;
    // 分组列要么自带 options,要么它的取值集由 transitions 定下来 —— 两者都给得出色板。
    const closed = optionsOf(field).length > 0 || transitionsOf(field).length > 0;
    if (!closed) continue;
    found.push({ view: String(view.id ?? ''), entity: entity.name, colorField: grouped });
  }
  return found;
}

/**
 * 由结构完全确定的那些 `formula`,以及确定不了时的沉默。
 *
 * **只在恰好两个 date 列时发。** 两个以上,哪个减哪个是猜 —— 而猜错一列静默变成负数或者
 * 一个荒谬的天数,没有任何门会报。恰好两列时没有第三种排法:声明序在前的是起点。
 *
 * 门槛是「整个实体上一条 `formula` 都没有」,与 `structural-declaration.mjs` 的
 * `declarationGaps()` 同一条 —— 一条引用了其中一列的 formula 已经证明作者在这些列上做过
 * 派生的判断,那这条门就没有话可说了。
 *
 * 不发 `$now` 比较。它需要知道那一列是「截止」还是「发生」,而这个区别只在名字里 ——
 * 读它就是长出第 12 个猜测器。
 */
export function structuralFormulas(domain) {
  const found = [];
  for (const entity of entitiesOf(domain)) {
    if (hasFormula(entity)) continue;
    const dates = fieldsOf(entity).filter(field => DATE_TYPES.has(typeOf(field)) && nameOf(field));
    if (dates.length !== 2) continue;
    const [from, to] = dates.map(nameOf);
    found.push({
      entity: entity.name,
      // 天数差。表达式只由这两列自己的名字构成 —— 名字在这里是**标识**(指向哪一列),
      // 不是证据(判断该不该发的是 date 列的**计数**)。
      formula: `DATEDIFF(${to}, ${from})`,
      dates: [from, to],
    });
  }
  return found;
}

/**
 * 结构上蕴含、声明里没有,而**这个模块不肯替作者写**的那些 —— 一条一个 finding。
 *
 * 与 `declarationGaps()` 的分工:那一个报「这份域缺什么」,给 `derive` 的门用;这一个报
 * 「我本来能写,但结构没把内容定下来,所以我沉默了」。两者的门槛故意一致(`category` 限
 * 声明过 transitions 的列),因为它们说的是同一件事的两面。
 */
function silences(domain) {
  const findings = [];
  for (const entity of entitiesOf(domain)) {
    const fields = fieldsOf(entity);

    // date 列多于两个:工期的两端是猜,沉默。
    if (!hasFormula(entity)) {
      const dates = fields.filter(field => DATE_TYPES.has(typeOf(field)) && nameOf(field));
      if (dates.length > 2) {
        findings.push({
          entity: entity.name,
          declaration: 'formula',
          because: `${dates.length} date field(s) on one entity, so which pair spans the `
            + 'duration is not determined by structure',
          dates: dates.map(nameOf),
        });
      }
    }

    // 一列的取值集与它的生命周期,缺哪一头都在这里出声 —— 两头的门槛都是**作者自己写过的
    // 另一半**,所以两条都零猜测。
    //
    // 缺 category(声明了 transitions):极性只有作者知道。门槛与 `declarationGaps()` 第 3
    // 条同集,理由也同:一个下拉框的取值常常没有极性(城市、型号、部门),而声明了
    // `transitions` 的列是作者亲手说过它有**生命周期**的。语料上 882 个字段声明了
    // transitions,其中不带 category 的只有 16 个 / 5 包(1%),所以这条门槛的对错被语料
    // 证过。
    //
    // 缺 transitions(声明了 category):`done` / `cancelled` 是「这一列有终态」的断言 ——
    // 作者已经说过它有生命周期,只是没说哪些边合法。语料标定与上一条严格对称:883 个字段带
    // `category`,866 个(98.1%)同时声明了 `transitions`,不声明的只有 17 个 / 17 包
    // (1.9%)。授权产物在这一头是 3.6% 对出厂 7.8%,而 `declarationGaps()` 的四条
    // (rollup/formula/category/colorField)里没有它 —— 缺的那一半此前没有任何门在报。
    //
    // 反向门槛同样是量出来的:**只有 `options` 不算生命周期断言**。1604 个字段带 options 而
    // 无 transitions,占带 options 字段的 64.5%、覆盖 386 个包(priority / source /
    // industry / os / location / role),给它们报缺转移图就是把 386 个包全部染红。
    //
    // 两头都只报,不补。从取值集猜边的方向与「终态即 done」是同一种错法:一张半对的状态图
    // 比没有状态图更糟,它看起来是对的。
    for (const field of fields) {
      const options = optionsOf(field);
      if (options.length === 0) continue;
      const hasCategory = options.some(option => String(option.category ?? '').trim() !== '');
      if (transitionsOf(field).length > 0) {
        if (hasCategory) continue;
        findings.push({
          entity: entity.name,
          field: nameOf(field),
          declaration: 'category',
          because: `${options.length} option(s) and a declared transition graph, and not one `
            + 'option carries a category; polarity is not derivable from graph structure at '
            + 'the accuracy this would need (89.6% per-field on 866 corpus fields)',
        });
        continue;
      }
      if (!hasCategory) continue;
      findings.push({
        entity: entity.name,
        field: nameOf(field),
        declaration: 'transitions',
        because: `${options.length} option(s) carrying a declared category, so this column was `
          + 'stated to have a lifecycle, and not one transition is declared; which edges are '
          + 'legal is not determined by the value set alone',
      });
    }
  }
  return findings;
}

/**
 * 一份域,加上授权期本来就该写下来的那些声明。
 *
 * 四件事,按 R15-PLAN 的价值排序:
 *   1. 闭值列带上 `options`(转移图的顶点补齐,值即标签)
 *   2. `options[].category` 直通 —— 作者写了就活到契约,没写就报 finding,**不猜**
 *   3. 视图 `colorField` 指向已分组字段(零猜测)
 *   4. `formula` 只在恰好两个 date 列时发
 *
 * 不动的:`rollup` 交给 `declarationGaps()` 报(它带着 `entity`/`from`/`via`/`measures`),
 * 而在授权产物上 `relationEdges()` 返回空集 —— 没有一个字段是 `relation` 型,所以
 * `rollup` 在那里**结构上不可达**,不是没写。这一条记在报告里,不在这里补。
 * `doneRatio`/`isClosed` 在整个渲染器和 scripts 里零消费者,补它们是造新功能不是修缺口。
 */
export function authoredDeclarations(domain) {
  const closed = new Map();
  for (const item of closedValueFields(domain)) {
    closed.set(`${item.entity}\u0000${item.field}`, item.values);
  }
  const colorFields = viewColorFields(domain);
  const formulas = structuralFormulas(domain);
  const byEntity = new Map();
  for (const formula of formulas) byEntity.set(formula.entity, formula);

  const entities = entitiesOf(domain).map(entity => {
    const fields = fieldsOf(entity).map(field => {
      const values = closed.get(`${entity.name}\u0000${nameOf(field)}`);
      if (!values) return field;
      const declared = new Map(optionsOf(field).map(option => [String(option.value ?? ''), option]));
      return {
        ...field,
        options: values.map(value => {
          const existing = declared.get(value);
          // 值即标签。不翻译、不改写 —— 一个 label 是作者的文案,而这里只有作者写下的值。
          // 出厂包在 7.8% 的字段上写 `category`,这条路径**原样保留**它:`...existing`
          // 展开在前,所以作者写过的 `category`/`color` 一个字都不动;`label` 只在作者
          // **没写**的时候兜底,而兜底的内容就是这个值自己。
          if (!existing) return { value, label: value };
          const label = String(existing.label ?? '').trim();
          return { ...existing, label: label === '' ? value : existing.label };
        }),
      };
    });
    return { ...entity, fields };
  });

  const views = Array.isArray(domain?.views) ? domain.views : [];
  const colorByView = new Map(colorFields.map(item => [item.view, item.colorField]));
  const nextViews = views.map(view => {
    if (!view || typeof view !== 'object') return view;
    const colorField = colorByView.get(String(view.id ?? ''));
    return colorField ? { ...view, colorField } : view;
  });

  return {
    ...domain,
    entities,
    ...(views.length > 0 ? { views: nextViews } : {}),
    colorFields,
    formulas,
    findings: silences(domain),
  };
}
