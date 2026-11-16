// 一条记录压缩成三四行时，读哪几个字段 —— 以及为什么这不是「按类型排个序取前 N」。
//
// 这个模块只在**没有声明**的时候说话。作者点名过的（视图的 `columns` / `summaryFields`、
// 实体 `ui` 的 `compactFields`）一律优先，见 `field-render.tsx` 的 `declaredSummaryFields`。
//
// ## 之前是什么，为什么不够
//
// 之前是一个纯桶排序，写在 `field-render.tsx` 里：
// `options>0 → 0`、`date → 1`、`person → 2`、`money → 3`、`numeric → 4`、`relation → 5`、其余 6，
// 桶内按声明顺序，取前 N。桶之间没有任何约束 —— 也就是说，**第 0 桶够大就能占满整张卡片**。
//
// 它判对了一条，这条保留：状态领头。一张读不出状态的卡片是一张读不出「这条记录现在怎么了」
// 的卡片，而 `options>0` 是「这一列的值域是封闭的」这个声明，封闭值域天生比自由文本好扫。
//
// 它判错的是「够了没有」。实测 417 个 pack 的 1337 个实体（≥5 字段、4 个格子全填满）：
//
//   - **650 个（48.6%）** 把一个 `required` 列挤掉、换进一个可选列。
//   - **254 个（19.0%）** 实体上有 relation/person 列，四个格子一个都没给它。
//   - **174 个（13.0%）** 四格里三格以上是枚举。
//
// 三条是同一件事的三个切面：桶排序把**同一类**字段排在一起，于是前 N 个天然同类。
// `TableReservation` 选出 `preferredTime, partySize, seatPreference, status` —— 四个枚举，
// 把这次预订的每一个属性都说清了，唯独没说**是谁订的**（`ownerId` 落选）。
// 这就是 `fill` 和 `hierarchy` 同时被扣的形状：格子是填满的，所以「多放几列」修不了它；
// 填进去的四个值互相之间没有层级，所以填满反而更难分辨主次。
//
// ## 现在是什么
//
// 三条规则，全部读**已有的声明**，一个字段名都不认（本仓库已有 11 个猜测器、
// 四次因「同一语义两份实现」翻车；`tests/summary-field-capacity.test.mjs` 最后一条守着这件事）：
//
//   1. **必填先于可选。** `required` 是作者写下的「没有这个值这条记录就不成立」，
//      那它也就是读者最需要在摘要里看到的。这是主次的第一来源，而且是声明的，不是猜的。
//   2. **每一类先占一格，再回头补第二格。** 按类轮转（round-robin）取，而不是按类排序取：
//      「状态、日期、人、钱」各一个，胜过「状态四个」。这一条同时解掉上面三个数字 ——
//      关联/人员列不再被枚举挤光，枚举也不再占满四格。
//   3. **同类内按声明顺序。** 作者把哪一列写在前面，就是他认为哪一列更要紧；
//      这一条不需要任何新信号，而且它是稳定的。
//
// 轮转不是「多放几列」：格子总数没变（`limit` 还是调用方给的那个）。变的是这几格**花在哪**。
//
// ## 实测效果（同一份语料，同样 4 个格子）
//
//   必填被可选挤掉     650 (48.6%) → 186 (13.9%)
//   有关联/人员却不选   254 (19.0%) →   2 ( 0.1%)
//   三格以上是枚举     174 (13.0%) →   2 ( 0.1%)
//   四格同一类          30 ( 2.2%) →   1 ( 0.1%)
//
// 格子数一个都没变：1337 个实体里，0 个实体的摘要行长度变了。这一条是这条修复的分寸所在 ——
// 「填满」不是目标，`fill` 之前也是满的。
//
// ## 剩下的 13.9% 是什么，为什么在这里停手
//
// 那 186 个里 **159 个（86.9%）** 落选的必填列属 `other` 档（自由文本），语料里最常见的具体
// 形状是一个必填的联系电话。规则 1 与规则 2 在 4 个格子上确实会打架：五个档各占一格就用完了
// 四格，一个自由文本的必填列排在第五。
//
// 试过「必填优先于轮转」：必填落选 186 → 5，但「有关联却不选」2 → 23、「一个枚举都不选」0 → 5
// —— 拿回了必填、丢掉了主次，正是这条修复要避免的那件事。
// 也试过「第一轮轮转、第二轮先补必填」：186 → 171，几乎没动，因为四格在第一轮就用完了。
//
// 所以停在这里，并且认为当前取舍是对的：一张卡片先说清「现在怎么了／什么时候／关于谁／多少」，
// 再说必填的联系方式。这不是「修不动」，是**4 个格子的预算下这两条规则不可同时最大化**，
// 而先给哪一条是有依据的。
//
// React-free，所以 `node --test` 能直接加载它、对 pack 语料断言这条规则的真实行为，
// 而不是对 `field-render.tsx` 的源码文本做正则 —— 与 `record-naming.ts` 同一个理由。

/** 摘要行看得懂的字段。`FieldContract` 的子集，`field-render.tsx` 的 `DeclaredField` 兼容。 */
export type SummarisableField = {
  readonly name: string;
  readonly label?: string;
  readonly type?: string;
  readonly required?: boolean;
  readonly options?: readonly string[];
  readonly relationEntity?: string;
};

// 与 `field-render.tsx` 的同名集合保持一致 —— 那边决定值**怎么格式化**，这边决定列
// **归哪一类**，两者不一致就会出现「一类里塞了两种东西」的轮转。
const MONEY_TYPES = new Set(['currency', 'money', 'price', 'amount']);
const QUANTITY_TYPES = new Set([
  'number', 'integer', 'decimal', 'rating', 'duration', 'percent', 'autonumber',
]);
const DATE_TYPES = new Set(['date', 'datetime', 'timestamp']);
const PERSON_TYPES = new Set(['user', 'person', 'owner', 'assignee']);
const IMAGE_TYPES = new Set(['image', 'photo', 'picture']);
// 摘要行放不下的两类：卡片上方已经画了图，长文在三行里读不完。
const PROSE_TYPES = new Set(['longtext', 'richtext']);

const lower = (value: unknown) => String(value ?? '').toLowerCase();

/**
 * 摘要行的类目。轮转就是在这几个类目之间转。
 *
 * 顺序即优先级，而且每一档都是一个**声明**能回答的问题：
 * 这条记录现在怎么了（封闭值域）／什么时候（日期）／关于谁（人、关联）／多少（钱、数量）／
 * 其它（自由文本）。「人」与「关联」是同一个问题的两种写法，所以同一档 ——
 * 一个 `user` 列和一个指向 `Customer` 的 `relation` 列都在回答「谁」。
 */
export type SummaryCategory = 'state' | 'time' | 'subject' | 'measure' | 'other';

const CATEGORY_ORDER: readonly SummaryCategory[] = ['state', 'time', 'subject', 'measure', 'other'];

/** 这一列回答哪个问题。只读声明：值域是否封闭、`type`、`relationEntity`。 */
export function summaryCategoryOf(field: SummarisableField): SummaryCategory {
  // 封闭值域先答 —— 一个带 `options` 的列是这条记录的状态或分类，不管它的 `type` 写成
  // `select`、`status` 还是 `multiSelect`（语料里三种都有）。
  if (field.options && field.options.length > 0) return 'state';
  const type = lower(field.type);
  if (DATE_TYPES.has(type)) return 'time';
  if (PERSON_TYPES.has(type)) return 'subject';
  if (type === 'relation' || (field.relationEntity ?? '') !== '') return 'subject';
  if (MONEY_TYPES.has(type) || QUANTITY_TYPES.has(type)) return 'measure';
  return 'other';
}

/**
 * 摘要行可以考虑的列。
 *
 * 图片与长文出局，理由在上面：卡片**领着**那张图，摘要行再画一次就是同一张图印两遍
 * （一次是图，一次是 `formatFieldValue` 眼里的它，对 `image` 而言那是一条 URL）。
 * 这一条是原 `summaryFieldsFor` 的行为，逐字保留。
 */
export function summaryFieldCandidates(
  fields: readonly SummarisableField[],
  exclude: readonly string[] = [],
): readonly SummarisableField[] {
  const excluded = new Set(exclude.filter(Boolean));
  return fields.filter(field =>
    !excluded.has(field.name)
    && !IMAGE_TYPES.has(lower(field.type))
    && !PROSE_TYPES.has(lower(field.type)));
}

/**
 * 摘要行的最终选择：主次分明的那几列。
 *
 * 两轮取。第一轮每个类目最多拿一格，按 `CATEGORY_ORDER` 走；名额还有剩，第二轮再按同样
 * 的顺序补第二格、第三格。所以四个格子给到「状态 + 日期 + 谁 + 多少」而不是「四个状态」，
 * 而一个只声明了枚举列的实体照样能填满 —— 轮转只改花在哪，不改总数。
 *
 * 每个类目内部：必填先于可选（作者说过没它不成立），同档再按声明顺序（作者写在前面的更要紧）。
 * 排序是确定的：同一份输入永远同一个答案，没有 `Math.random`、没有读时间、没有读字段名。
 */
export function rankedSummaryFields(
  fields: readonly SummarisableField[],
  options: { exclude?: readonly string[]; limit?: number } = {},
): readonly SummarisableField[] {
  const { exclude = [], limit = 3 } = options;
  if (limit <= 0) return [];
  const candidates = summaryFieldCandidates(fields, exclude);

  // 分桶，桶内定序。`index` 是声明顺序，也是同档内的决胜键 —— 它让整个排序稳定。
  const buckets = new Map<SummaryCategory, { field: SummarisableField; index: number }[]>();
  candidates.forEach((field, index) => {
    const category = summaryCategoryOf(field);
    const bucket = buckets.get(category);
    if (bucket) bucket.push({ field, index });
    else buckets.set(category, [{ field, index }]);
  });
  for (const bucket of buckets.values()) {
    bucket.sort((a, b) =>
      (Number(b.field.required === true) - Number(a.field.required === true))
      || (a.index - b.index));
  }

  // 轮转。每一圈每个类目最多让出一格；某一圈一格都没让出（所有桶都空了）就停，
  // 否则 `limit` 大于候选数时这里会转不完。
  const picked: SummarisableField[] = [];
  const cursor = new Map<SummaryCategory, number>();
  while (picked.length < limit) {
    let tookOne = false;
    for (const category of CATEGORY_ORDER) {
      if (picked.length >= limit) break;
      const bucket = buckets.get(category);
      if (!bucket) continue;
      const at = cursor.get(category) ?? 0;
      if (at >= bucket.length) continue;
      picked.push(bucket[at].field);
      cursor.set(category, at + 1);
      tookOne = true;
    }
    if (!tookOne) break;
  }
  return picked;
}
