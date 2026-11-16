// 一条日期轴按什么分桶,由数据本身的跨度决定,不是永远按月。
//
// 原来一律 `toISOString().slice(0, 7)`:一份「每日/每周习惯完成数量」的柱状图、一份「月度情绪
// 与睡眠趋势」的折线图,数据都落在最近 30 天里,画出来是两根柱子(2026-08、2026-09)和两个点
// —— 请求要的是逐日的曲线,读者看到的是一个季度视图。跨度 ≤ 62 天按天,≤ 400 天按周
// (周一为键),再长按月。键都是 ISO 前缀,所以排序不变。
const DAY_MS = 86_400_000;
export type DateBucket = 'day' | 'week' | 'month';
export function dateBucketFor(spanMs: number): DateBucket {
  if (spanMs <= 62 * DAY_MS) return 'day';
  if (spanMs <= 400 * DAY_MS) return 'week';
  return 'month';
}
export function dateBucketKey(date: Date, bucket: DateBucket): string {
  if (bucket === 'month') return date.toISOString().slice(0, 7);
  if (bucket === 'day') return date.toISOString().slice(0, 10);
  const monday = new Date(date.getTime());
  const offset = (monday.getUTCDay() + 6) % 7;
  monday.setUTCDate(monday.getUTCDate() - offset);
  return monday.toISOString().slice(0, 10);
}
function parseDate(raw: unknown): Date | null {
  const date = new Date(typeof raw === "number" ? raw : String(raw));
  return Number.isFinite(date.getTime()) ? date : null;
}

export function aggregateChartSeries(
  records: readonly Record<string, unknown>[],
  spec: {
    dimension: string;
    date?: boolean;
    measure?: string;
    aggregate?: string;
    states?: readonly string[];
  },
): { key: string; value: number }[] {
  const totals = new Map<string, number>(
    (spec.states ?? []).map((key) => [key, 0]),
  );
  const counts = new Map<string, number>();
  let bucket: DateBucket = 'month';
  if (spec.date) {
    let min = Infinity; let max = -Infinity;
    for (const record of records) {
      const date = parseDate(record[spec.dimension]);
      if (!date) continue;
      min = Math.min(min, date.getTime()); max = Math.max(max, date.getTime());
    }
    bucket = Number.isFinite(min) ? dateBucketFor(max - min) : 'month';
  }
  for (const record of records) {
    const raw = record[spec.dimension];
    if (raw === undefined || raw === null || raw === "") continue;
    let key = String(raw);
    if (spec.date) {
      const date = parseDate(raw);
      if (!date) continue;
      key = dateBucketKey(date, bucket);
    }
    const amount = spec.measure ? Number(record[spec.measure]) : 1;
    if (!Number.isFinite(amount)) continue;
    totals.set(key, (totals.get(key) ?? 0) + amount);
    counts.set(key, (counts.get(key) ?? 0) + 1);
  }
  const entries = [...totals].map(([key, total]) => ({
    key,
    value:
      spec.aggregate === "average" && spec.measure
        ? total / (counts.get(key) || 1)
        : total,
  }));
  if (spec.date) return entries.sort((a, b) => a.key.localeCompare(b.key));
  if (spec.states) return entries;
  // A `text` month column is a timeline even though `spec.date` is false — 月份 is honestly
  // text (「2026年8月」), which is why `month-window.ts` carries `isPeriodColumn` at all.
  // Sorting those by value draws a line whose axis reads 2026年3月 · 2026年2月 · 2026年6月 ·
  // 2025年12月: every point correct, the shape meaningless. Measured on an admin console's
  // 总花费趋势 over 12 monthly rows.
  //
  // Only when *every* key parses as a month. A mixed dimension has no chronology to sort by,
  // and 「biggest first」 is the right default for the categorical case it then is.
  const asMonths = entries.map(entry => ({ entry, at: monthKeyAt(entry.key) }));
  if (asMonths.length > 1 && asMonths.every(row => row.at !== null)) {
    return asMonths
      .sort((a, b) => (a.at as number) - (b.at as number))
      .map(row => row.entry);
  }
  return entries.sort((a, b) => b.value - a.value);
}

// The same literal `month-window.ts` reads, kept here rather than imported because this
// module has no imports at all — it is the pure arithmetic the chart surfaces share, and a
// dependency on a React-adjacent module is what that buys. The two are asserted equal by
// chart-series-month-order.test.mjs, so a change to one that is not made to the other is a
// red test rather than a silently unsorted axis.
const A_MONTH_LITERAL = /^\s*(\d{4})\s*[-/年.·]\s*(\d{1,2})\s*月?\s*$/u;

function monthKeyAt(key: string): number | null {
  const matched = A_MONTH_LITERAL.exec(key);
  if (!matched) return null;
  const month = Number(matched[2]);
  if (!(month >= 1 && month <= 12)) return null;
  return Number(matched[1]) * 12 + month;
}

// ── 同一份分布只画一次 ────────────────────────────────────────────────────────
//
// 实测一份餐饮门店产物的首页:同一个「实体 × 状态字段」的分布被画了四遍 —— 顶部声明的
// 环图、环图卡里那段文字版百分比、「待办与风险」的芯片行、底部实体卡头上的芯片行。四处
// 里没有一处是错的,合起来是一整页在重复同一句话,而真正的层次(先看读数、再看走势)被
// 稀释掉了。判据算在一处,交给每一个可能重画它的面板,而不是让四个面板各自猜。
// `null` 是契约里真实存在的第三个值:投影把没写的键写成 `null` 而不是抹掉,`contract.ts`
// 又是 `as const`,于是一个只写 `string | undefined` 的签名会在 typecheck 上把整条发布路
// 挡死 —— 这个仓库为同一族毛病付过一次(见 `MetricTile` 上关于 TS2367 的那段)。
export type DeclaredChartShape = {
  chartType?: string | null;
  entity?: string | null;
  xField?: string | null;
};

// 构成型(环/饼)与趋势型(线/柱/面)。首页给趋势那张更大的宽度,构成图并排在旁边 ——
// 「一列等宽等高的卡片」正是没有主次的那个形状。
export function chartRole(chartType: string | null | undefined): 'composition' | 'trend' {
  return ['pie', 'donut'].includes(String(chartType ?? '')) ? 'composition' : 'trend';
}

export function distributionKey(entity: string, field: string): string {
  return `${entity}.${field}`;
}

// 这一页的声明图已经画掉了哪几份分布。
//
// `xField` 缺席时要认 `dimensionOf` 走的同一条路 —— 它先挑生命周期列,所以一张没写
// `xField` 的环图画的正是状态分布,而账上必须记得到它,否则下面三处照旧重画。
export function distributionsDrawnBy(
  charts: readonly DeclaredChartShape[],
  subject: string,
  lifecycleFieldOf: (entity: string) => string | null | undefined,
): Set<string> {
  const drawn = new Set<string>();
  for (const chart of charts) {
    const entity = chart.entity || subject;
    if (!entity) continue;
    const field = chart.xField || lifecycleFieldOf(entity);
    if (field) drawn.add(distributionKey(entity, field));
  }
  return drawn;
}
