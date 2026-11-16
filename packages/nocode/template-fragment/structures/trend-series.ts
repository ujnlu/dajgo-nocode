// The time axis of the home page's trend card, computed rather than assumed.
//
// The card it feeds drew a 218px slab of colour over the number 7 and told the reader
// nothing, and three separate decisions in the old inline `bucketsFor` were responsible.
// Each one is reversed here, and each one is generic — none of them reads a field name.
//
//   contiguous   The old map held a key only for a day that *had* records, and the chart
//                plotted those keys on a category axis, evenly spaced. A real run's
//                buckets were 08-23…08-28 and then 09-01: a four-day gap drawn with the
//                same 107.8px step as the one-day gaps beside it. That is not an
//                unreadable chart, it is a wrong one — the axis claimed a shape the data
//                does not have. Buckets now run end to end over the observed range and a
//                period with no records carries a real 0. Seeding an empty period is the
//                rule `chart-view.tsx` already follows for a declared state set, for the
//                same reason: the zero is information, and it is measured, not invented.
//
//   stepped      The old code was always days, then kept the last seven populated ones.
//                A `startDate` spanning three quarters therefore came out as seven
//                scattered days labelled `MM-DD`, with the year gone and everything
//                before them silently dropped while the card's headline summed only what
//                survived. The step is now the finest one whose contiguous buckets fit
//                the whole span, so the window is the data's own and the headline is a
//                total of exactly what is drawn.
//
//   integral     A count of records has no half. The old chart's own gridlines sat at
//                0 / 0.5 / 1 / 1.5 / 2 records, which is a scale the entity cannot take a
//                value on. `integral` tells the axis so.
//
// Kept from the old version, because it was right: two distinct periods is the floor for
// calling anything a trend. A fixture-seeded product writes every row in one second, and
// a card headed 「走势」 over a single column is a claim the data does not support.

export type TrendStep = 'day' | 'week' | 'month' | 'year';
export type TrendBucket = { readonly label: string; readonly value: number };
export type TrendSample = { readonly at: unknown; readonly value: number };
export type TrendSeries = {
  readonly buckets: readonly TrendBucket[];
  readonly step: TrendStep;
  readonly integral: boolean;
};

// Twelve is a year of months, the same ceiling `chart-view.tsx` uses, and the widest a
// card ~660px on a desktop and ~330px on a phone can label without recharts dropping
// every other tick.
export const MAX_TREND_BUCKETS = 12;
const DAY_MS = 86_400_000;

// UTC throughout. A date column is a calendar day, not an instant, and reading
// `2026-08-23` through a local getter west of Greenwich moves it to the 22nd — which
// would put a record in a bucket the axis does not label it under.
function utcDayIndex(value: unknown): number | null {
  if (value === null || value === undefined || value === '') return null;
  const at = value instanceof Date ? value.getTime() : Date.parse(String(value));
  if (Number.isNaN(at)) return null;
  return Math.floor(at / DAY_MS);
}

const dateOf = (dayIndex: number) => new Date(dayIndex * DAY_MS);

// Monday of the week a day belongs to. `Date.UTC(1970,0,1)` was a Thursday, so day index
// 0 is a Thursday and the shift to Monday is +3 before the modulo.
const weekStart = (dayIndex: number) => dayIndex - (((dayIndex % 7) + 3 + 7) % 7);
const pad = (value: number) => String(value).padStart(2, '0');

// The bucket a day falls in, as a sortable key, plus the tick that names it. Day and week
// keep `MM-DD` — a week is labelled by the Monday it opens on — and the coarser two carry
// the year, because a chart spanning quarters that labels its ticks `08` is ambiguous
// between August and 2008.
function bucketOf(dayIndex: number, step: TrendStep): { key: string; label: string } {
  // Snap first. A week's key must be its Monday's, or a record lands under a key the
  // slot map does not hold and is dropped in silence — which is what the suite's
  // 40-day case caught: two samples in, one bar out. Month and year snap on their own,
  // because they are built from the calendar fields rather than the day.
  const date = dateOf(step === 'week' ? weekStart(dayIndex) : dayIndex);
  const year = date.getUTCFullYear();
  const month = date.getUTCMonth() + 1;
  const day = date.getUTCDate();
  if (step === 'year') return { key: `${year}`, label: `${year}` };
  if (step === 'month') return { key: `${year}-${pad(month)}`, label: `${year}-${pad(month)}` };
  return { key: `${year}-${pad(month)}-${pad(day)}`, label: `${pad(month)}-${pad(day)}` };
}

// The start of each period from `first` through `last`, inclusive, in order and with
// nothing missing. This is the whole point of the module: the gaps are emitted.
function periodStarts(first: number, last: number, step: TrendStep): number[] {
  const starts: number[] = [];
  if (step === 'day') {
    for (let day = first; day <= last; day += 1) starts.push(day);
    return starts;
  }
  if (step === 'week') {
    for (let day = weekStart(first); day <= last; day += 7) starts.push(day);
    return starts;
  }
  const from = dateOf(first);
  const to = dateOf(last);
  if (step === 'month') {
    let year = from.getUTCFullYear();
    let month = from.getUTCMonth();
    while (year < to.getUTCFullYear() || (year === to.getUTCFullYear() && month <= to.getUTCMonth())) {
      starts.push(Math.floor(Date.UTC(year, month, 1) / DAY_MS));
      month += 1;
      if (month > 11) { month = 0; year += 1; }
    }
    return starts;
  }
  for (let year = from.getUTCFullYear(); year <= to.getUTCFullYear(); year += 1) {
    starts.push(Math.floor(Date.UTC(year, 0, 1) / DAY_MS));
  }
  return starts;
}

const STEPS: readonly TrendStep[] = ['day', 'week', 'month', 'year'];

// The finest step whose contiguous buckets fit the card. Finest, not coarsest: a fortnight
// of daily records is a fortnight of bars, and only a span that cannot be drawn day by day
// gets rolled up. A span too long even for years — birth dates across four decades — keeps
// years and shows the most recent twelve, which is still a contiguous axis and still says
// so on its ticks.
function stepFor(first: number, last: number): TrendStep {
  for (const step of STEPS) {
    if (periodStarts(first, last, step).length <= MAX_TREND_BUCKETS) return step;
  }
  return 'year';
}

export function trendSeries(samples: readonly TrendSample[]): TrendSeries | null {
  const dated: { day: number; value: number }[] = [];
  for (const sample of samples) {
    const day = utcDayIndex(sample.at);
    if (day === null) continue;
    const value = Number(sample.value);
    dated.push({ day, value: Number.isFinite(value) ? value : 0 });
  }
  if (dated.length === 0) return null;
  // The floor is two distinct *days*, checked before any roll-up: it is the question
  // "did this happen at more than one time", and the answer must not depend on which
  // step the span happened to pick.
  if (new Set(dated.map(entry => entry.day)).size < 2) return null;

  const first = Math.min(...dated.map(entry => entry.day));
  const last = Math.max(...dated.map(entry => entry.day));
  const step = stepFor(first, last);

  const slotOf = new Map<string, number>();
  const values: { label: string; value: number }[] = [];
  for (const start of periodStarts(first, last, step)) {
    const { key, label } = bucketOf(start, step);
    if (slotOf.has(key)) continue;
    slotOf.set(key, values.length);
    values.push({ label, value: 0 });
  }
  for (const entry of dated) {
    const slot = slotOf.get(bucketOf(entry.day, step).key);
    // A sample outside the emitted range cannot happen — the range is the samples' own
    // min and max — but a bucket miss must drop the value rather than invent a slot for
    // it, because the alternative is a bar the axis does not label.
    if (slot === undefined) continue;
    values[slot].value += entry.value;
  }

  const buckets = values.slice(-MAX_TREND_BUCKETS);
  if (buckets.length < 2) return null;
  // Whole numbers in, whole numbers out: a count is integral, and so is a sum of integers.
  const integral = buckets.every(bucket => Number.isInteger(bucket.value));
  return { buckets, step, integral };
}

// An axis tick is read at a glance or it is not a tick. `compact` notation is
// locale-aware in the way that matters: `zh-CN` gives 128万 and `en` gives 1.3M, which
// are two conventions rather than a translation of one into the other. An unparseable
// locale throws `RangeError` rather than falling back, and a chart with no Y axis is a
// worse outcome than one with unformatted numbers.
export function compactNumberFor(locale: string) {
  try {
    const formatter = new Intl.NumberFormat(locale || undefined, {
      notation: 'compact',
      maximumFractionDigits: 1,
    });
    return (value: number) => formatter.format(value);
  } catch {
    return (value: number) => String(value);
  }
}

/**
 * 一张柱图的文字等价物 —— 读屏听得到的那一份,也是把 SVG 变成有名字的图形所需的那个名字。
 *
 * 这两张图此前都是一个没有可访问名、也没有等价数据的 `<svg>`:验收的原话是「趋势图 SVG
 * 没有可访问名称或等价数据说明」,而 Nielsen 那份把「帮助与文档」判成 0/4。
 * 读屏用户在这里得到的是「图形」两个字,别的什么都没有。
 *
 * 两句话:这张图画的是什么,以及每一根柱子是多少。数字全部来自已经画出来的那批桶,
 * 所以它不可能和图不一致 —— 它就是图。
 *
 * 桶多的时候只念首尾和峰值:一句念三十个数没有人听得完,而「从哪到哪、最高在哪」正是
 * 一个看得见的人扫一眼柱图得到的东西。
 */
export function chartAccessibleText(
  title: string,
  buckets: readonly { label: string; value: number }[],
  format: (value: number) => string = value => String(value),
): string {
  if (buckets.length === 0) return title;
  const parts = buckets.length <= 6
    ? buckets.map(bucket => `${bucket.label} ${format(bucket.value)}`)
    : (() => {
      const peak = buckets.reduce((best, bucket) => (bucket.value > best.value ? bucket : best), buckets[0]);
      const first = buckets[0];
      const last = buckets[buckets.length - 1];
      return [
        `${first.label} ${format(first.value)}`,
        `\u2026`,
        `${last.label} ${format(last.value)}`,
        `\u5cf0\u503c ${peak.label} ${format(peak.value)}`,
      ];
    })();
  return `${title}\uff1a${parts.join('\uff0c')}`;
}

/**
 * 把一排「每个阶段现在各有多少条」读成漏斗。
 *
 * 交付的招聘漏斗是六根等高柱,验收判「可打开,但只是等高阶段分布柱」,并列出它缺的东西:
 * 阶段间转化率、流失率、停留时间。停留时间要历史,这里给不了(状态变更没有读路径);
 * 转化和流失给得了,而且不需要任何新数据 —— 它们就在这几根柱子里。
 *
 * 关键是别把相邻两根柱子相除当成转化率。柱子是**此刻停在这一阶段**的条数,不是走过它的条数:
 * 一个已经录用的人早就不在「面试中」那根柱子里了,拿面试中 3 除以简历筛选 4 得出的 75%
 * 什么也不是。快照能诚实得出的是**累计到达**:走到第 i 阶段的人 = 现在停在 i 及其之后的
 * 所有人。于是 `到达(i+1) / 到达(i)` 是一个真的转化率,`到达(i) - 到达(i+1)` 是真的流失。
 *
 * 只对有序的生命周期状态成立 —— 调用方负责只在阶段顺序是契约自己声明的那一份时才用它。
 */
export function funnelStages(
  buckets: readonly { label: string; value: number }[],
): { label: string; here: number; reached: number; conversion: number | null; dropped: number }[] {
  const reachedAt: number[] = [];
  let running = 0;
  for (let index = buckets.length - 1; index >= 0; index -= 1) {
    running += buckets[index].value;
    reachedAt[index] = running;
  }
  return buckets.map((bucket, index) => {
    const previous = index === 0 ? null : reachedAt[index - 1];
    return {
      label: bucket.label,
      here: bucket.value,
      reached: reachedAt[index],
      // 上一阶段一个人都没到过时不谈转化率 —— 0 除以 0 不是 0%,是没有答案。
      conversion: previous === null || previous === 0 ? null : reachedAt[index] / previous,
      dropped: previous === null ? 0 : previous - reachedAt[index],
    };
  });
}
