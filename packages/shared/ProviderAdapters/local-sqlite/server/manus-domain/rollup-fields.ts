// A parent's 合计, computed from the rows that point at it.
//
// This is the fourth writer of a `derived` column, and the one the corpus was missing.
// `derive` already reports `derived-field-nothing-writes` for a field no import, workflow
// or business rule fills, and its own note says why: "there is no field-level formula
// anywhere in this stack". That is true of a formula over the record's *own* columns and
// it was never the shape most of these fields are. 总金额 on a 报销单 is a sum over the
// expense lines; 应发合计 on a 工资单 is a sum over the salary components; 假期余额 is a sum
// over a leave ledger. All three are aggregates over an inbound relation, which the
// contract can already describe exactly.
//
// Measured over the 416 shipped packs: **360 parent/child pairs across 142 packs** where a
// child entity holds a relation to a parent and carries a money column of its own. The
// structure is everywhere; only 6 packs name a total on the parent, and that is the
// authors declining to declare a column nothing could fill rather than evidence nobody
// wanted one -- the corpus was written against a stack with no way to say this.
//
// Read-side, never stored. A stored total is a second source of truth that goes stale the
// moment a line is edited, and this product has no transaction spanning the two writes.
// The cost is one query per rollup declaration per request, not per row: `rollupValuesFor`
// takes the children once and returns a lookup, so a list of 200 parents is still one read.
//
// 这个文件走的是**一条关系边**,而一条边有两头,所以它现在管两个方向:
//
//   入向  `rollupValuesFor` —— 子→父,聚合指过来的那些行。
//   出向  `lookupValuesFor` —— 本行→目标,取那一行的一列(汇率表、单价表、税率表)。
//
// 出向那一半是一个退化的 rollup:同一条边、同一套两种关系写法的解析(`parentKeysOf`)、
// 同一条「目标表读一次、之后每行一次 Map 命中」的批量纪律。写成第二个文件就是第二份遍历,
// 而两份遍历会在「id 还是身份串」这件事上分岔 —— 这个文件的注释里已经记过那个分岔的代价。
import type { DomainEntity, DomainField } from './types';

export type RollupSpec = {
  /** The child entity holding the rows to aggregate. */
  readonly entity: string;
  /** The child's own relation field pointing back at this parent. */
  readonly via: string;
  readonly aggregate: 'sum' | 'count' | 'average' | 'min' | 'max';
  /** The child column being aggregated. Omitted for `count`. */
  readonly field?: string;
  /**
   * 只统计满足这一条的子行 —— 通常是「除掉已取消的那些」。
   *
   * 没有它的时候,一个 `sum` 对每一条子行一视同仁,于是**取消一笔销售不可能让总营收变小**。
   * 一份交付因此被判 major:「取消 TRY 44,990 的 BTA-319 后总营收未减少;之后新增 TRY 1,000
   * 时总额仅从 337,430 增至 338,430」—— 后半句是同一件事的另一面:那个总额从来就没有减过。
   *
   * 一个字段和一个判据,不是表达式:`{ field, equals }` 或 `{ field, notIn: [...] }`。要表达的
   * 东西就是「哪些行算数」,而多一个解析器就多一整类它自己的缺陷 —— `formula-fields.ts` 的
   * 同一条理由。
   */
  readonly where?: {
    readonly field: string;
    readonly equals?: unknown;
    readonly notIn?: readonly unknown[];
    /**
     * 范围与集合 —— 「只算金额大于 X 的」「只算这几个状态里的」。
     *
     * 等值与排除答不了「条件聚合」里最常问的那一半:一个门槛。`sum` 之上没有 `gte`,
     * 「大额订单合计」「达到起提金额的部分」就只能整列去掉,或者整列算进来。
     *
     * 数值边界比的是**数**,不是字符串:判据和 `numberOf` 共用同一个数字表示,否则
     * `'1,234.50'` 进得了 sum 却进不了 `gte` —— 同一个格子在同一次聚合里有两种身份。
     *
     * 日期范围**不在这里**。`本月`/`近 30 天` 需要一个「现在」,而「现在」在这个栈里已经有
     * 三份实现(`workflow-values.ts`、`contract-runtime.ts`、`record-invariants.ts` 的
     * `$now`/`$today`)。在这里定义第四个,等于同一个语义第四次分岔 —— 而分岔只会在跨月的
     * 那一天、在某一个时区上显出来。等那一族统一到一处,这里接过去就是多认两个记号。
     */
    readonly gt?: number;
    readonly gte?: number;
    readonly lt?: number;
    readonly lte?: number;
    readonly in?: readonly unknown[];
  };
};

export type RollupField = { readonly name: string; readonly spec: RollupSpec };

/** `where` 读得懂就带上,读不懂当作没写 —— 和 `rollupsOf` 对其它键同一条。 */
function rollupWhere(given: unknown): { where: RollupSpec['where'] } | null {
  if (!given || typeof given !== 'object') return null;
  const { field, equals, notIn } = given as Record<string, unknown>;
  if (typeof field !== 'string' || !field) return null;
  const clause: {
    field: string; equals?: unknown; notIn?: unknown[];
    gt?: number; gte?: number; lt?: number; lte?: number; in?: unknown[];
  } = { field };
  // 每一个判据各自读:一句读不懂的 `gte` 不该把它旁边读得懂的 `equals` 一起丢掉,而一个
  // 「读不懂 → 整条 where 消失」的读法会让那条聚合悄悄退回「每一行都算」。
  for (const bound of ['gt', 'gte', 'lt', 'lte'] as const) {
    const value = (given as Record<string, unknown>)[bound];
    // `typeof value === 'number'` 还不够:`NaN` 是 number,而和 `NaN` 比大小恒为 false,
    // 于是那一列会静默变成 0 —— 一个没人写过的合计。
    if (typeof value === 'number' && Number.isFinite(value)) clause[bound] = value;
  }
  const inside = (given as Record<string, unknown>).in;
  // 空集合是一句读不懂的声明,不是「什么都不算」:一个作者写 `in: []` 想说的绝不是
  // 「这个合计恒为 0」。
  if (Array.isArray(inside) && inside.length > 0) clause.in = [...inside];
  if (Array.isArray(notIn)) clause.notIn = [...notIn];
  if (equals !== undefined) clause.equals = equals;
  // 一个字段名加零个判据什么也没说 —— 和从前 `{field}` 单独出现时同一个答案。
  return Object.keys(clause).length > 1 ? { where: clause } : null;
}

const AGGREGATES = new Set(['sum', 'count', 'average', 'min', 'max']);

/** The rollups this entity declares, ignoring anything malformed rather than throwing. */
export function rollupsOf(entity: Pick<DomainEntity, 'fields'>): RollupField[] {
  const found: RollupField[] = [];
  for (const field of entity.fields ?? []) {
    const spec = (field as DomainField).rollup;
    if (!spec || typeof spec !== 'object') continue;
    const { entity: child, via, aggregate, field: column } = spec as Record<string, unknown>;
    if (typeof child !== 'string' || !child) continue;
    if (typeof via !== 'string' || !via) continue;
    if (typeof aggregate !== 'string' || !AGGREGATES.has(aggregate)) continue;
    // Every aggregate but `count` needs a column to aggregate; a `sum` with none would
    // silently be a count wearing a currency label.
    if (aggregate !== 'count' && (typeof column !== 'string' || !column)) continue;
    found.push({
      name: field.name,
      spec: {
        entity: child,
        via,
        aggregate: aggregate as RollupSpec['aggregate'],
        ...(typeof column === 'string' && column ? { field: column } : {}),
        ...(rollupWhere((spec as Record<string, unknown>).where) ?? {}),
      },
    });
  }
  return found;
}

/**
 * Which parent a child row belongs to — and, read the other way, the two spellings a row
 * could use to name an outbound target. `lookupValuesFor` indexes by the same pair, which
 * is why the two directions agree about what "this relation points there" means.
 *
 * Two forms, because two writers disagree and both are legitimate — the same pair
 * `entity-detail-view.tsx` reconciles when it draws these rows. A form stores the target's
 * `id`; `fixtures --apply` stores its identity string, which is what makes a seeded
 * relation readable in a table instead of an opaque uuid. A matcher that knew only one
 * would compute a total over seeded rows and zero over typed ones, or the reverse.
 */
function parentKeysOf(parent: Record<string, unknown>, primaryField: string): string[] {
  const keys = [String(parent.id ?? '')];
  const identity = parent[primaryField];
  if (typeof identity === 'string' && identity !== '') keys.push(identity);
  return keys.filter(key => key !== '');
}

function numberOf(value: unknown): number | null {
  if (typeof value === 'number') return Number.isFinite(value) ? value : null;
  if (typeof value !== 'string' || value.trim() === '') return null;
  // Match numeric field validation and formulas: accepted formatting must not make
  // a stored value disappear from sums, averages or extrema.
  const parsed = Number(value.replace(/[,\s]/gu, ''));
  return Number.isFinite(parsed) ? parsed : null;
}

/** 一个能比大小的界,或者没有 —— 读不懂的界当作没写,和 `rollupWhere` 同一条。 */
function boundOf(given: unknown): number | null {
  return typeof given === 'number' && Number.isFinite(given) ? given : null;
}

/** 这一行算不算数。没有 `where` 就每一行都算,和从前一样。 */
function counted(spec: RollupSpec, row: Record<string, unknown>): boolean {
  const rule = spec.where;
  if (!rule) return true;
  const value = row[rule.field];
  // 写了几条就要同时满足几条 —— 「已确认且金额达到 1000」是一句话,不是两条规则。
  if (rule.notIn && rule.notIn.some(excluded => excluded === value)) return false;
  // 判据在这里再读一次,而不是信任调用方:`rollupValuesFor` 是导出的,`record-invariants`
  // 那一侧和测试都直接构造 spec 传进来。读不懂的界如果在这里被当成一个真的界,那一列会
  // 静默变成 0 —— 而这个文件的纪律是「读不懂当作没写」,不是「读不懂就谁都不算」。
  if (Array.isArray(rule.in) && rule.in.length > 0
    && !rule.in.some(allowed => allowed === value)) return false;
  if (rule.equals !== undefined && value !== rule.equals) return false;
  const gt = boundOf(rule.gt), gte = boundOf(rule.gte);
  const lt = boundOf(rule.lt), lte = boundOf(rule.lte);
  if (gt !== null || gte !== null || lt !== null || lte !== null) {
    // 和求和那一侧同一个数字表示。读不出数的格子在任何区间里都不算数:它不在区间左边,
    // 也不在右边 —— 它没有位置,而把它当 0 会让一堆空格挤进 `gte: 0`。
    const number = numberOf(value);
    if (number === null) return false;
    if (gt !== null && !(number > gt)) return false;
    if (gte !== null && !(number >= gte)) return false;
    if (lt !== null && !(number < lt)) return false;
    if (lte !== null && !(number <= lte)) return false;
  }
  return true;
}

// 一列日期的 min / max:ISO 日期串的字典序就是时间序,所以最早/最晚一天不需要解析成数字。
// 此前 `numberOf` 把 `'2026-09-05'` 过滤掉,一条 `{ aggregate: 'max', field: workDate }` 的
// 「最近考勤日期」在每一行上都是 null —— derive 收下了声明,列画在表上,值永远是空格。
// 而空的日期列还会让页面把这个实体当成有月份的东西去筛。
function dateExtreme(spec: RollupSpec, rows: Record<string, unknown>[]): string | null {
  const days = rows
    .map(row => row[spec.field as string])
    .filter((value): value is string => typeof value === 'string' && value.trim() !== ''
      && !Number.isNaN(Date.parse(value)));
  if (days.length === 0) return null;
  return days.reduce((best, value) => (spec.aggregate === 'min' ? value < best : value > best) ? value : best);
}

function aggregate(spec: RollupSpec, all: Record<string, unknown>[]): number | string | null {
  // 过滤发生在计数之前,所以 `count` 也跟着变小 —— 「有多少笔有效销售」和「有多少笔销售」
  // 是两个数,而声明了 `where` 的那个问的是前者。
  const rows = all.filter(row => counted(spec, row));
  if (spec.aggregate === 'count') return rows.length;
  const values = rows
    .map(row => numberOf(row[spec.field as string]))
    .filter((value): value is number => value !== null);
  // An empty set is 0 for a sum and 0 for a count -- both are true statements about "no
  // lines yet". It is *not* 0 for an average, a min or a max, which have no value at all
  // there, and printing 0 would be a number nobody computed.
  if (spec.aggregate === 'sum') return values.reduce((total, value) => total + value, 0);
  if (values.length === 0) {
    return spec.aggregate === 'min' || spec.aggregate === 'max' ? dateExtreme(spec, rows) : null;
  }
  if (spec.aggregate === 'average') {
    return values.reduce((total, value) => total + value, 0) / values.length;
  }
  return spec.aggregate === 'min' ? Math.min(...values) : Math.max(...values);
}

/**
 * The value of one rollup for every parent, keyed by the parent's stored `id`.
 *
 * `children` is read once by the caller and passed in, which is the whole point: this runs
 * on the list path, and a per-row query here would be one read per record per rollup.
 */
export function rollupValuesFor(
  spec: RollupSpec,
  parents: readonly Record<string, unknown>[],
  primaryField: string,
  children: readonly Record<string, unknown>[],
): Map<string, number | string | null> {
  const byKey = new Map<string, Record<string, unknown>[]>();
  for (const child of children) {
    const key = String(child[spec.via] ?? '');
    if (key === '') continue;
    const bucket = byKey.get(key);
    if (bucket) bucket.push(child);
    else byKey.set(key, [child]);
  }
  const values = new Map<string, number | string | null>();
  for (const parent of parents) {
    const rows: Record<string, unknown>[] = [];
    const seen = new Set<Record<string, unknown>>();
    for (const key of parentKeysOf(parent, primaryField)) {
      for (const row of byKey.get(key) ?? []) {
        // A child could match on both spellings only if the parent's id and its identity
        // string were equal, but the guard costs nothing and a double-counted total is the
        // kind of wrong nobody checks.
        if (seen.has(row)) continue;
        seen.add(row);
        rows.push(row);
      }
    }
    values.set(String(parent.id ?? ''), aggregate(spec, rows));
  }
  return values;
}

/**
 * 出向单值查找 —— 本行的引用指向另一个实体,把那一行的某列取过来。
 *
 * 这是一个**退化的 rollup**,所以它在这个文件里,共用上面那一套关系解析,而不是第二份遍历。
 * 差别只有两处,而两处都不值得一个新机制:
 *
 *   方向  rollup 是子→父(入向,子行拿着指回来的那个引用);这个是本行→目标(出向,
 *         引用长在本行上)。同一条边,从两头看。
 *   基数  目标恰好一行,所以没有 `aggregate`:一个 `sum` 加一个数没有意义。
 *
 * 缺的就是这一条:formula 只读 `record[name]` —— 本行自己的列。于是「金额 × 汇率」里的汇率、
 * 「数量 × 单价」里的单价,只要它住在另一张表上,就一个字也写不出来。汇率表、单价表、税率表、
 * 档位表都是这个形状:一张少数几行的参照表,和一列指向它的引用。
 *
 * 取值不限于数字:`formula` 那一侧自己会把读不出数的当空,而一个名称、一个币种代码取过来
 * 是给 `valueTemplate` 和列表用的 —— 在这里把类型收窄成 `number` 等于替下游做一个它没要的决定。
 */
export type LookupSpec = {
  /** 被指向的那个实体。 */
  readonly entity: string;
  /** 本行上那个指向它的关系字段。 */
  readonly via: string;
  /** 从命中的那一行取哪一列。 */
  readonly field: string;
};

export type LookupField = { readonly name: string; readonly spec: LookupSpec };

/**
 * 这个实体声明的出向查找,读不懂的忽略而不是抛错 —— 和 `rollupsOf` 同一条纪律。
 *
 * 键名是 `lookupField`,不是 `lookup`:`lookup` 在 `DomainEntity` 上已经被
 * `record-lookup.ts` 的检索策略占了(那是一个排序/匹配策略,不是取值)。同名不同义的两个键
 * 在同一份契约里,迟早会有一个被当成另一个读。
 */
export function lookupsOf(entity: Pick<DomainEntity, 'fields'>): LookupField[] {
  const found: LookupField[] = [];
  for (const field of entity.fields ?? []) {
    const spec = (field as { lookupField?: unknown }).lookupField;
    if (!spec || typeof spec !== 'object') continue;
    const { entity: target, via, field: column } = spec as Record<string, unknown>;
    if (typeof target !== 'string' || !target) continue;
    if (typeof via !== 'string' || !via) continue;
    // 三个键都得有:少了取哪一列,这个声明就没说出要什么。
    if (typeof column !== 'string' || !column) continue;
    found.push({ name: field.name, spec: { entity: target, via, field: column } });
  }
  return found;
}

/**
 * 一条出向查找在每一行上的值,按本行的 `id` 索引。
 *
 * 目标表读一次、索引一次,之后每一行是一次 Map 命中 —— 和 `rollupValuesFor` 同一条:
 * 一张 50 行的表不能变成 50 次查找。所以 `targets` 由调用方读进来传下来,而这个函数一次
 * 也不回去查库。
 */
export function lookupValuesFor(
  spec: LookupSpec,
  rows: readonly Record<string, unknown>[],
  targetPrimaryField: string,
  targets: readonly Record<string, unknown>[],
): Map<string, unknown> {
  const byKey = new Map<string, Record<string, unknown>>();
  for (const target of targets) {
    // 入向那一侧用同一个函数把父记录的两种写法列出来;这里把它们做成索引的键。
    for (const key of parentKeysOf(target, targetPrimaryField)) {
      // 先到先得:两行争同一个键(一行的身份串等于另一行的 id)时保留先出现的那个,
      // 而不是让后面的悄悄改写一个已经解析对了的引用。
      if (!byKey.has(key)) byKey.set(key, target);
    }
  }
  const values = new Map<string, unknown>();
  for (const row of rows) {
    const reference = row[spec.via];
    const key = typeof reference === 'string' || typeof reference === 'number'
      ? String(reference) : '';
    const target = key === '' ? undefined : byKey.get(key);
    const value = target ? target[spec.field] : undefined;
    // 引用为空、指向一行不存在的记录、目标上没有那一列 —— 三种都是「这一格没有值」,
    // 而不是 0:一个没人算过的 0 会一路参与本行的算术。
    values.set(String(row.id ?? ''), value === undefined ? null : value);
  }
  return values;
}
