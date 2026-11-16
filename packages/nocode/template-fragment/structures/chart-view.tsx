import { aggregateChartSeries, chartRole } from './chart-series';
import { usePanelRecords } from './dashboard-summary';
import { timelineFieldOf } from './month-scope';
import { isPeriodColumn } from './month-window';
// The analytical surface. An eighth canonical kind, and the cheapest one to have added:
// `@/components/ui/chart.tsx` is already in the template and `recharts` is already in
// its `package.json`, so nothing new is installed for it.
//
// It exists because the corpus asks for it constantly and got a stat card. Over the 416
// packs, `ChartView`, `ForecastTrendView`, `ConversionFunnelView`, `DrilldownChartView`
// and `WaterfallView` all normalized to `Dashboard`, which renders a count — a View
// declared as 「传感器分析」 came out as the number 12 in a box.
//
// What it draws is decided from the contract, never from a field's name. A dimension is
// something with a small closed set of values (a lifecycle, an options field) or a date;
// a measure is a declared numeric or money field, and failing that the count of records,
// which is always meaningful. When the entity has neither, this renders the list — a
// missing precondition is a reason to fall back, not to draw an empty axis, the same
// rule BoardView and CalendarView already follow.
import { useMemo } from 'react';
import { readableEntityFields, ReadGate, useDeclaredQuery, usePermissions, useRecords, useRelationLabels, ViewRoot } from '@/business';
import type { DomainRecord, ViewContract } from '@/business/types';
import { CONTRACT } from './contract-i18n';
import {
  ChartContainer, ChartTooltip, ChartTooltipContent, type ChartConfig,
} from '@/components/ui/chart';
import { Bar, BarChart, CartesianGrid, XAxis, YAxis, Line, LineChart, Pie, PieChart, Cell } from 'recharts';
import { EmptyState } from './empty-state';
import { EntityListView } from './entity-list-view';
import { isDateField, isNumericField, type DeclaredField } from './field-render';
import { formatFieldValue } from '@/components/structures';
import { isAdditiveMeasure } from './measure-additivity';
import { optionCopy } from './option-copy';
import { entityIcon } from './icons';
import { LoadFailure } from './load-failure';
import { LoadingLines } from './loading-state';
import { chartAccessibleText, funnelStages } from './trend-series';
import { cn } from '@/lib/utils';
import {
  BODY_MUTED, PAGE_HEADER, PAGE_PAD, PAGE_STACK, PAGE_WIDE, SURFACE, SURFACE_PAD,
  TITLE_CARD, TITLE_PAGE,
} from './design-system';
import { pick } from './copy';
import { TabularExport } from './tabular-export';

const COPY = {
  // 漏斗那一行:走到过这一阶段的条数、相对上一阶段的转化率、以及在上一阶段掉队的条数。
  reached: (reached: string) => pick({ in: `${reached} tercapai`, zh: `到达 ${reached}`, 'zh-TW': `到达 ${reached}`, pt: `${reached} chegaram`, ru: `дошло ${reached}`, en: `${reached} reached`, pl: `${reached} osiągnięto`, es: `${reached} alcanzados`, de: `${reached} erreicht`, it: `${reached} raggiunti`, fr: `${reached} atteints`, ja: `${reached} 件到達`, ar: `${reached} وصلوا`, ko: `${reached}건 도달`, tr: `${reached} ulaştı` }),
  funnelStep: (reached: string, rate: number, dropped: string) => pick({ in: `${reached} · ${rate}% · ${dropped} gugur`,
    zh: `到达 ${reached} · 转化 ${rate}% · 掉队 ${dropped}`, 'zh-TW': `到达 ${reached} · 轉化 ${rate}% · 掉队 ${dropped}`,
    pt: `${reached} · ${rate}% · ${dropped} saíram`,
    ru: `дошло ${reached} · ${rate}% · отсеялось ${dropped}`, en: `${reached} · ${rate}% · ${dropped} dropped`, pl: `${reached} · ${rate}% · ${dropped} odpadło`, es: `${reached} · ${rate}% · ${dropped} perdidos`, de: `${reached} · ${rate}% · ${dropped} abgesprungen`, it: `${reached} · ${rate}% · ${dropped} persi`, fr: `${reached} · ${rate}% · ${dropped} perdus`, ja: `${reached} · ${rate}% · ${dropped} 件離脱`, ar: `${reached} · ${rate}% · ${dropped} تسربوا`,
    ko: `${reached} · ${rate}% · 이탈 ${dropped}`,
    tr: `${reached} · %${rate} · ${dropped} ayrıldı`,
  }),
  // 图表正在取数时读给读屏的那一句。`aria-busy` 是给机器的,这一句是给人的 ——
  // 两者少一个,一张空图和一张还没到的图在页面上就是同一个东西。
  loading: pick({ in: 'Memuat', zh: '加载中', 'zh-TW': '載入中', pt: 'Carregando', ru: 'Загрузка', en: 'Loading', pl: 'Ładowanie', es: 'Cargando', de: 'Wird geladen', it: 'Caricamento', fr: 'Chargement', ja: '読み込み中', ar: 'جارٍ التحميل', ko: '불러오는 중', tr: 'Yükleniyor' }),
  count: pick({ in: 'Catatan', zh: '记录数', 'zh-TW': '記錄數', pt: 'Registros', ru: 'Записи', en: 'Records', pl: 'Rekordy', fr: 'Enregistrements', de: 'Datensätze', it: 'Record', es: 'Registros', ja: 'レコード', ar: 'السجلات', ko: '레코드 수', tr: 'Kayıt' }),
  by: pick({ in: 'oleh', zh: '按', 'zh-TW': '按', pt: 'por', ru: 'по', en: 'by', pl: 'według', fr: 'par', de: 'nach', it: 'per', es: 'por', ja: '／', ar: 'بحسب', ko: '기준:', tr: 'ölçüt' }),
  // The副标题 says which arithmetic produced the bars. A sum and an average of the same
  // column are different readings and the plot looks identical either way — the same
  // reason `StatTile` prints 合计 beside its own figure.
  average: pick({ in: 'Rata-rata', zh: '平均', 'zh-TW': '平均', pt: 'Média de', ru: 'Среднее', en: 'Average', pl: 'Średnia', fr: 'Moyenne', de: 'Durchschnitt', it: 'Media', es: 'Media', ja: '平均', ar: 'المتوسط', ko: '평균', tr: 'Ortalama' }),
};

// A dimension with more distinct values than this is not a chart, it is a table with
// bars on it. 12 is a year of months, which is the largest honest case.
const MAX_BUCKETS = 12;
// A date axis is capped by the *newest* buckets it may show, not the oldest twelve. The
// series arrives sorted ascending, so `slice(0, 12)` on a 30-day daily axis kept the first
// twelve days and dropped this week — the one a habit tracker's reader opened the chart for.
// 62 is two months of days, or a year of weeks; `chart-series.ts` picks the bucket by span.
const MAX_DATE_BUCKETS = 62;
// 一张份额图的图例要说份额:「环形图显示总体完成率」问的是一个百分比,`Done: 100 / Skipped: 5`
// 让读者自己做除法。整数百分比,分母是这张图画出来的所有桶。
function shareOf(value: number, buckets: readonly { value: number }[]): number {
  const total = buckets.reduce((sum, bucket) => sum + (Number.isFinite(bucket.value) ? bucket.value : 0), 0);
  return total > 0 ? Math.round((value / total) * 100) : 0;
}

// An axis is read at a glance or it is not an axis.
//
// A measure summing to 1 284 500 drew `1284500` down the left of the plot at 48px of
// width, so the digits either overflowed the gutter or were clipped by it, and either
// way nobody reads seven figures off a tick. `compact` notation is locale-aware in the
// way that matters here: `zh-CN` gives 128万 and `en` gives 1.3M, which are the two
// conventions and not a translation of one into the other.
const compactNumber = (() => {
  const options: Intl.NumberFormatOptions = { notation: 'compact', maximumFractionDigits: 1 };
  try {
    const formatter = new Intl.NumberFormat(CONTRACT.locale || undefined, options);
    return (value: number) => formatter.format(value);
  } catch {
    // An unparseable locale throws RangeError rather than falling back, and a chart with
    // no Y axis is a worse outcome than a chart with unformatted numbers.
    return (value: number) => String(value);
  }
})();

// How wide a tick label may be before it is cut, counted in columns rather than in
// characters: 待客户回复 is five characters and twelve columns, `pending-customer` is
// sixteen of each, and a cap in characters clips one of them at a third the width of the
// other. Recharts hides a label that would collide with its neighbour, so an uncapped
// axis does not overlap — it silently drops half its own labels instead.
const AXIS_LABEL_COLUMNS = 12;

function shortTick(value: unknown): string {
  const text = String(value ?? '');
  let columns = 0;
  for (let index = 0; index < text.length; index += 1) {
    columns += /[\u1100-\u115F\u2E80-\uA4CF\uAC00-\uD7A3\uF900-\uFAFF\uFE30-\uFE4F\uFF00-\uFF60\uFFE0-\uFFE6]/u.test(text[index]) ? 2 : 1;
    if (columns > AXIS_LABEL_COLUMNS) return `${text.slice(0, index)}\u2026`;
  }
  return text;
}

type Bucket = { readonly label: string; readonly value: number };

// The axes this View states for itself, when it states any.
//
// `charts` has been projected into the contract for as long as `metrics` has and nothing
// read it, so a View could declare 「按月份看总花费」 and get whatever the guess below
// produced. One entry per chart is the shipped shape; a `Chart` View is one surface, so it
// reads the first and `derive` reports the rest rather than drawing a page of them
// silently.
function declaredAxes(chart: NonNullable<ViewContract['charts']>[number] | undefined) {
  if (!chart) return null;
  const x = typeof chart.xField === 'string' && chart.xField ? chart.xField : null;
  const y = typeof chart.yField === 'string' && chart.yField ? chart.yField : null;
  const aggregate = String(chart.aggregate ?? '').toLowerCase();
  if (!x && !y) return null;
  return { x, y, aggregate: aggregate === 'count' || aggregate === 'average' ? aggregate : 'sum' };
}

function dimensionOf(
  entity: string,
  fields: readonly DeclaredField[],
  view: ViewContract,
  axes: ReturnType<typeof declaredAxes>,
) {
  // Declared wins, and a declared column that the entity does not carry falls through to
  // the guess rather than drawing an empty axis — the same rule every other declaration in
  // this renderer follows about a field that resolves to nothing.
  if (axes?.x) {
    const field = fields.find(candidate => candidate.name === axes.x);
    if (field) {
      const machine = CONTRACT.stateMachines.find(
        candidate => candidate.entity === entity && candidate.field === field.name,
      );
      return { field, states: machine?.states ?? field.options ?? null };
    }
  }
  const machine = CONTRACT.stateMachines.find(
    candidate => candidate.entity === entity
      && (!view.stateField || candidate.field === view.stateField),
  );
  if (machine && machine.states.length > 0) {
    const field = fields.find(candidate => candidate.name === machine.field);
    if (field) return { field, states: machine.states };
  }
  const optionField = fields.find(field => (field.options?.length ?? 0) > 1
    && (field.options?.length ?? 0) <= MAX_BUCKETS);
  if (optionField) return { field: optionField, states: optionField.options ?? [] };
  const dateField = fields.find(field => isDateField(field.type));
  if (dateField) return { field: dateField, states: null };
  return null;
}

// One plot. A `Chart` View draws one per declared entry in `charts`, and one from the guess
// when it declares none.
//
// Its own component rather than a loop inside `ChartView`, because the bucket arithmetic is
// a `useMemo` and a hook cannot be called once per element of a list — the same constraint
// `MonthGridBand` states about `useRecordsAcross`. A component per chart is the shape React
// does allow, and it is what `StatTile` already does one file over.
function ChartPanel({
  view, entity, fields, records, chart, isPending, failed, onRetry, compact = false,
}: {
  view: ViewContract;
  entity: string;
  fields: readonly DeclaredField[];
  records: readonly DomainRecord[];
  chart: NonNullable<ViewContract['charts']>[number] | undefined;
  isPending: boolean;
  failed: boolean;
  onRetry: () => void;
  // 这块图是首页上的一格,不是图表页上的一块。首页每张卡都自带一对「导出 CSV / 导出
  // Excel」和一段文字版漏斗时,一屏里有六个导出按钮和三份把图上的数再念一遍的文字 ——
  // 页头已经有整页导出,而图例就在图旁边。图表页那条路一个字不动:那里这些行是页面内容。
  compact?: boolean;
}) {
  const axes = declaredAxes(chart);
  const dimension = dimensionOf(entity, fields, view, axes);
  // 这排柱子是不是一条生命周期。只有它是的时候,桶的顺序才是契约声明的阶段顺序 ——
  // 而累计到达只有在顺序有意义时才有意义。一个 `select` 的选项(来源、渠道)没有先后,
  // 拿它算「转化率」就是编。
  const isLifecycle = Boolean(dimension && CONTRACT.stateMachines.some(machine =>
    machine.entity === entity && machine.field === dimension.field.name && machine.lifecycle));
  const declaredMeasure = axes?.y
    ? fields.find(field => field.name === axes.y) ?? null
    : null;
  // Same rule as the dimension: declared wins, and a declared column the entity does not
  // carry falls through to the guess rather than silently turning the chart into a record
  // tally. `count` is the one declaration that *means* no measure.
  const measure = axes?.aggregate === 'count'
    ? null
    // 「是数字」不等于「加得起来」:单据号右对齐是对的,求和不是。见 `isAdditiveMeasure`。
    // 没有可加的列时落回 `null`,图表就去数记录条数 —— 那是一个真的数。
    : declaredMeasure
      ?? fields.find(field => isNumericField(field.type) && isAdditiveMeasure(field.type))
      ?? null;

  const relationFields = CONTRACT.entities.find(candidate => candidate.name === entity)?.fields
    .filter(field => fields.some(visible => visible.name === field.name)) ?? [];
  const relationNames = useRelationLabels(relationFields);
  const buckets = useMemo<readonly Bucket[]>(() => {
    if (!dimension) return [];
    const normalized = dimension.field.type === 'relation' ? records.map(record => ({
      ...record, [dimension.field.name]: relationNames.rowOf(dimension.field.name, record[dimension.field.name])?.id ?? record[dimension.field.name],
    })) : records;
    return aggregateChartSeries(normalized, { dimension: dimension.field.name, date: isDateField(dimension.field.type), measure: measure?.name, aggregate: axes?.aggregate, states: dimension.states ?? undefined })
      // A boolean dimension buckets on `true` / `false`, and those are storage words, not
      // labels: a measured church console drew 「Contribuições anônimas × identificadas」
      // with a legend reading `true: 17,3 mil / false: 14,6 mil` beside a table that said
      // Sim / Não for the same column. Same formatter as the table, same two words.
      .slice(isDateField(dimension.field.type) ? -MAX_DATE_BUCKETS : 0, isDateField(dimension.field.type) ? undefined : MAX_BUCKETS)
      .map(({key,value})=>({label:dimension.field.type==='relation'?relationNames.labelOf(dimension.field.name,key)
        :dimension.field.type==='boolean'?String(formatFieldValue(key==='true', {type:'boolean'})):String(optionCopy(dimension.field,key)),value}));
  }, [axes, dimension, measure, records, relationNames]);

  if (!dimension) return null;

  // 份额图和坐标轴图是两种排版,不是同一块画布上的两个 `chartType`:环图要图例贴着画,
  // 坐标轴图要整幅宽度。
  const isRing = ['pie', 'donut'].includes(String(chart?.chartType));

  const config: ChartConfig = {
    value: { label: measure ? measure.label : COPY.count, color: 'var(--chart-1)' },
  };
  const caption = `${axes?.aggregate === 'average' && measure ? `${COPY.average} ` : ''}`
    + `${measure ? measure.label : COPY.count} ${COPY.by} ${dimension.field.label}`;

  // `min-w-0`：这张卡是网格项，网格项的自动最小宽度取内容的 min-content，而 recharts 的
  // ResponsiveContainer 量出的宽度会把内容撑到上一次测量的像素数——实测一份律所首页在 390px
  // 下一张「Aylık Nakit Akışı」卡宽 481px，整页横向滚动（judge --url 75）。轨道按外部算，
  // 卡片得先允许自己比内容窄。
  return (
    <div className={cn(SURFACE, SURFACE_PAD, 'min-w-0 space-y-2')} data-chart-panel={caption} aria-busy={isPending || undefined}>
      {/* Its own caption, because two panels on one page are two different readings and a
          single subtitle over both would describe neither. `h2`, for the same reason the
          dashboard's section titles are: a page of plots with no heading structure is one
          long unlabelled region to anything that navigates by heading. */}
      {/* `TITLE_CARD`,不是一行灰色小字。这块图和它旁边的「最近更新」是同一层的两张卡,
          而一张写着 `text-muted-foreground text-sm` 的标题在另一张 `TITLE_CARD` 旁边读起来
          像脚注 —— 首页上那张 hero 图的标题尤其不该比它自己的坐标轴还轻。 */}
      <h2 className={TITLE_CARD}>{chart?.title ?? caption}</h2>
      {isPending && <p role="status" className="sr-only">{COPY.loading}</p>}
      {isPending && <LoadingLines lines={5} />}
      {failed && !isPending && <LoadFailure compact onRetry={onRetry} />}
      {!failed && !isPending && buckets.length === 0 && <EmptyState entity={entity} compact />}
      {/* `min-h`, because `ChartContainer` is `aspect-video` and an aspect ratio on a
          phone is a height: at 390px the plot came out 200px tall, of which the axis
          labels took a third. The max stays — the same ratio on a 1440px page would
          otherwise draw a 700px chart above the table it is a reading of. */}
      {!failed && !isPending && buckets.length > 0 && (isRing ? (
        /* 环和它的图例并排,而不是环在上、一段折行的文字在最底下。
           实测一份餐饮首页:环图只有色块,唯一的图例是卡片底部那行
           「待接单: 3 · 25% 制作中: 3 · 25% …」—— 读者要在一个圆和一段句子之间来回对色,
           而这段句子又和「待办与风险」、底部实体卡上的芯片行讲着同一件事。图例贴着环画,
           一行一格:色点、名字、数与份额,数字右对齐等宽。 */
        <div className="flex flex-wrap items-center gap-x-6 gap-y-3">
          <ChartContainer
            config={config}
            className="aspect-square h-[11rem] w-[11rem] shrink-0"
            role="img"
            aria-label={chartAccessibleText(caption, buckets as Bucket[], compactNumber)}
          >
            <PieChart>
              <Pie data={buckets as Bucket[]} dataKey="value" nameKey="label" innerRadius={chart?.chartType==='donut'?'58%':0} outerRadius="88%" paddingAngle={2}>
                {buckets.map((bucket,index)=><Cell key={bucket.label} fill={`var(--chart-${index%5+1})`} stroke="var(--card)" />)}
              </Pie>
              <ChartTooltip content={<ChartTooltipContent />} />
            </PieChart>
          </ChartContainer>
          <ul className="min-w-0 flex-1 space-y-1.5 text-sm">
            {buckets.map((bucket, index) => (
              <li
                key={bucket.label}
                data-share-percent={shareOf(bucket.value, buckets)}
                className="flex items-baseline justify-between gap-3"
              >
                <span className="flex min-w-0 items-baseline gap-2">
                  <span
                    aria-hidden="true"
                    className="size-2.5 shrink-0 translate-y-px rounded-full"
                    style={{ backgroundColor: `var(--chart-${index % 5 + 1})` }}
                  />
                  <span className="min-w-0 break-words">{bucket.label}</span>
                </span>
                <span className={cn(BODY_MUTED, 'shrink-0 whitespace-nowrap tabular-nums')}>
                  {compactNumber(bucket.value)} · {shareOf(bucket.value, buckets)}%
                </span>
              </li>
            ))}
          </ul>
        </div>
      ) : (
        <ChartContainer
          config={config}
          className="max-h-[22rem] min-h-[16rem] w-full"
          role="img"
          aria-label={chartAccessibleText(caption, buckets as Bucket[], compactNumber)}
        >
          {chart?.chartType==='line' ? <LineChart data={buckets as Bucket[]} margin={{left:8,right:8,top:8}}>
            <CartesianGrid vertical={false} /><XAxis dataKey="label" tickLine={false} axisLine={false} /><YAxis allowDecimals={false} tickLine={false} axisLine={false} />
            <ChartTooltip content={<ChartTooltipContent />} /><Line type="monotone" dataKey="value" stroke="var(--chart-1)" strokeWidth={2} dot />
          </LineChart> : (
          <BarChart data={buckets as Bucket[]} margin={{ left: 8, right: 8, top: 8 }}>
            <CartesianGrid vertical={false} />
            <XAxis
              dataKey="label"
              tickLine={false}
              axisLine={false}
              tickMargin={8}
              tickFormatter={shortTick}
            />
            <YAxis tickLine={false} axisLine={false} width={48} tickFormatter={compactNumber} />
            <ChartTooltip content={<ChartTooltipContent />} />
            {/* A cap on the bar, not on the chart. Two buckets across 1200px drew two
                500px slabs, which reads as a pair of panels rather than as a comparison;
                the bars keep their spacing and the plot keeps its width. */}
            <Bar dataKey="value" fill="var(--color-value)" radius={4} maxBarSize={72} />
          </BarChart>
          )}
        </ChartContainer>
      ))}
      {/* 这张图正在汇总的那几行 —— 桶,不是桶下面的记录。记录在页脚的内嵌列表上有自己的
          三件套;读者站在图上要的是图上的数:维度一列、度量一列,与 `aria-label` 念出来的
          同一份 `buckets`。 */}
      {!compact && !failed && !isPending && buckets.length > 0 && (
        <TabularExport
          surface="chart"
          title={chart?.title ?? caption}
          headers={[dimension.field.label ?? dimension.field.name, measure ? measure.label : COPY.count]}
          rows={() => buckets.map(bucket => [bucket.label, bucket.value])}
          count={buckets.length}
        />
      )}
      {/* 阶段顺序是契约自己声明的那一份时,这排柱子就是一个漏斗 —— 把它当漏斗读。
          判据与「为什么不能拿相邻两根柱子相除」见 `funnelStages`。 */}
      {!compact && !failed && !isPending && isLifecycle && buckets.length > 1 && (
        <ol className="grid gap-2 @2xl:grid-cols-2 @4xl:grid-cols-3" data-funnel={entity}>
          {/* `flex-wrap` + 数字串 `whitespace-nowrap`:三列网格里一格只有 ~180px,「到达 16 · 转化 67% · 掉队 8」
              本身就占 170px,原先 `shrink-0` 把阶段名挤到十几像素宽,「已拥有」被竖着一字一行折了三行。
              现在数字串放不下就整段掉到下一行,阶段名永远占满一整行。 */}
          {funnelStages(buckets as Bucket[]).map(stage => (
            <li key={stage.label} className="flex flex-wrap items-baseline justify-between gap-x-2 gap-y-0.5 text-sm">
              {/* 阶段名不省略 —— 与 `dashboard-summary.tsx` 的构成图例同一条,同一份验收意见。 */}
              <span className="min-w-0 break-words">{stage.label}</span>
              <span className={cn(BODY_MUTED, 'whitespace-nowrap tabular-nums')}>
                {stage.conversion === null
                  ? COPY.reached(compactNumber(stage.reached))
                  : COPY.funnelStep(compactNumber(stage.reached), Math.round(stage.conversion * 100), compactNumber(stage.dropped))}
              </span>
            </li>
          ))}
        </ol>
      )}
    </div>
  );
}

export function ChartView({ view }: { view: ViewContract }) {
  const entity = view.entities[0] ?? '';
  const permissions = usePermissions(entity);
  const fields = readableEntityFields(entity, permissions.readableFields);
  // The same two-hook pattern every records surface here uses, and for the same reason:
  // React forbids a conditional hook, so both are called and each disables itself.
  const all = useRecords(view.query ? '' : entity);
  const scoped = useDeclaredQuery(view.query);
  const records: readonly DomainRecord[] = view.query ? scoped.data?.records ?? [] : all.data ?? [];
  const isPending = view.query ? scoped.isPending : all.isPending;
  // 失败不是「没有数据」。两个 hook 里只有一个是活的,所以这两行跟着 `records` 和 `isPending`
  // 走同一条三元。见 `load-failure.tsx`:请求失败以 `data ?? []` 到达,画出来是一张空图,而
  // 一张空图是在说这门生意这个月什么都没发生。
  const isError = view.query ? scoped.isError : all.isError;
  const retry = () => { void (view.query ? scoped.refetch() : all.refetch()); };
  const PageIcon = entityIcon(CONTRACT.entities.find(candidate => candidate.name === entity)?.label);

  // Every declared chart, not just the first.
  //
  // `charts[0]` was the whole of it, and `derive-precheck` had to report the rest as
  // 「declared and not drawn」 — a warning about this renderer's own limit rather than about
  // anything the payload got wrong. A View that declares 「按月份看总花费」 and 「按类目看
  // 金额」 is asking for two readings of one entity, and stacking them is what a report page
  // is. One entry is still the common case and renders exactly as before.
  const charts = view.charts && view.charts.length > 0 ? view.charts : [undefined];
  // A panel with no dimension draws nothing; a page where *none* of them has one is not a
  // chart page at all, and falls back to the records — a missing precondition is a reason
  // to fall back, not to draw an empty axis, the same rule BoardView and CalendarView
  // already follow.
  // 每张图看的是它自己声明的实体。`charts[].entity` 在 Dashboard 上早就生效（见
  // `DeclaredDashboardChart`），而 Chart View 这条路此前把每一张图都按页面实体的记录来画：
  // 一份微信贷产品在 Loan 页上声明了「月度收款」（Payment）和「客户按区域」（Customer），
  // 六张图全部画成 Loan 状态漏斗，标题写的是收款、画的是合同。维度存在与否也按各自的实体判。
  const drawable = charts.filter(chart => {
    const own = chart?.entity && chart.entity !== entity ? chart.entity : null;
    if (!own) return dimensionOf(entity, fields, view, declaredAxes(chart)) !== null;
    return dimensionOf(own, readableEntityFields(own, true), view, declaredAxes(chart)) !== null;
  });
  if (drawable.length === 0) return <EntityListView view={view} />;

  return (
    <ReadGate entity={entity}>
      <ViewRoot viewId={view.id} className={cn(PAGE_WIDE, PAGE_STACK, PAGE_PAD)}>
        <div className={PAGE_HEADER}>
          <h1 className={cn('flex items-center gap-2.5', TITLE_PAGE)}>
            {PageIcon && <PageIcon className="size-6 text-primary" aria-hidden="true" />}
            {view.title}
          </h1>
        </div>

        {drawable.map((chart, index) => (
          chart?.entity && chart.entity !== entity
            // 另一个实体的图：自己取自己的记录（与 Dashboard 上的声明图同一个 hook）。
            ? <DeclaredDashboardChart key={chart.id ?? `chart-${index}`} view={view} chart={chart} />
            : <ChartPanel
              // The declared id when there is one, otherwise the position: `charts` is a
              // fixed list from the contract, so an index is stable here.
              key={chart?.id ?? `chart-${index}`}
              view={view}
              entity={entity}
              fields={fields}
              records={records}
              chart={chart}
              isPending={isPending}
              failed={isError}
              onRetry={retry}
            />
        ))}

        {/* The records themselves, under the chart. A chart is a reading of the data and
            not a replacement for it, and this is also what keeps an analytical View's
            entity reachable: every custom command, every grant and the lifecycle stepper
            live on the list surface, so routing a View here rather than to `List` must
            not cost the product any of them. */}
        <EntityListView view={view} embedded />
      </ViewRoot>
    </ReadGate>
  );
}

function DeclaredDashboardChart({view,chart,compact}:{view:ViewContract;chart:NonNullable<ViewContract['charts']>[number];compact?:boolean}) {
  const entity=chart.entity??view.entities[0]??'';
  const panel=usePanelRecords(entity,view.query);
  // A chart whose dimension is the same column the month window scopes on has exactly one
  // category left after the scope: 12 monthly rows over 12 distinct months draw a single
  // dot, and the requirement it was declared for —「总花费…趋势」— is refused by the page's
  // own month picker. Measured on an admin console: `xField: "period"` against a `text`
  // month column, 12 rows in the database, one point on the line.
  //
  // Only when the dimension *is* that column. A chart grouped by department or category
  // stays scoped, which is what keeps it agreeing with the tiles beside it.
  const dimension=chart.xField??'';
  const scopedOnItsOwnDimension=Boolean(dimension)
    &&timelineFieldOf(entity,panel.unscopedRecords)?.name===dimension
    &&isPeriodColumn(panel.unscopedRecords,dimension);
  const records=scopedOnItsOwnDimension?panel.unscopedRecords:panel.records;
  return <ChartPanel view={view} chart={chart} entity={entity} fields={panel.fields} records={records} isPending={panel.isPending} failed={panel.failed} onRetry={()=>{void panel.retry();}} compact={compact} />;
}

/**
 * 一个仪表盘声明的图,按它们各自回答的问题分成两组画。
 *
 * 此前是一条 `xl:grid-cols-2` 的等宽网格,三张图排成「环 / 线 / 环」—— 一张回答「生意
 * 怎么样」的走势图和一张回答「都停在哪」的构成图拿到同样的宽度和同样的高度,而第三张
 * 独占一行。业界那套后台仪表盘收敛到的形状是一张 hero 图占更大宽度、其余次要图并排在旁,
 * 而分组的判据契约自己就说得出:`chartType`(见 `chartRole`)。
 *
 * 调用方给列数 —— 走势那一组坐在 hero 栏里(一栏),构成那一组并排(两栏),两处宽度不同,
 * 所以网格属于页面而不属于这个组件。
 */
export function DeclaredDashboardCharts(
  {view,kind,className}:{view:ViewContract;kind:'trend'|'composition';className?:string},
) {
  const charts=(view.charts??[]).filter(chart=>chartRole(chart.chartType)===kind);
  return charts.length ? <section data-declared-charts={kind} className={cn('grid min-w-0 gap-4',className)}>{charts.map((chart,index)=><DeclaredDashboardChart key={chart.id??index} view={view} chart={chart} compact />)}</section> : null;
}
