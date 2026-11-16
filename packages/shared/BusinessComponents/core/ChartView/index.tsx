import {
  Bar,
  BarChart,
  Cell,
  Funnel,
  FunnelChart,
  Line,
  LineChart,
  Pie,
  PieChart,
  XAxis,
} from "recharts";
import {
  ChartContainer,
  ChartTooltip,
  ChartTooltipContent,
} from "@/components/ui/chart";
import type { BatchBAppearance, BatchBContentProps } from "../shared/batchB";
import {
  BatchBCard,
  BatchBFrame,
  batchBTitle,
  batchBValue,
  defineBatchBDescriptor,
} from "../shared/batchB";

const recipe = {
  name: "ChartView",
  role: "quantitative-chart",
  itemRole: "series-point",
  capability: "trend-analysis",
  useWhen: "Values need visual trend or magnitude comparison.",
  avoidWhen: "Exact tabular values are the only requirement.",
  variants: ["default", "compact", "focused"],
  emptyLabel: "Chart",
} as const;
const chartColors = [
  "var(--business-color-accent)",
  "color-mix(in srgb, var(--business-color-accent) 70%, var(--business-color-text))",
  "var(--business-color-text)",
  "color-mix(in srgb, var(--business-color-accent) 45%, var(--business-color-surface))",
  "var(--business-color-border)",
] as const;
export const nonInteractiveChartProps = { tabIndex: -1 } as const;
export const nonInteractivePieProps = { rootTabIndex: -1 } as const;

export type ChartViewAppearance = BatchBAppearance;
export interface ChartViewProps extends BatchBContentProps {
  readonly appearance?: ChartViewAppearance;
  readonly chartType?: "bar" | "line" | "donut" | "funnel";
}

export function chartNumericValue(value: unknown): number | null {
  if (typeof value === "number") return Number.isFinite(value) ? value : null;
  if (typeof value !== "string" || value.trim().length === 0) return null;
  const normalized = value
    .trim()
    .replace(/[\s,￥¥$€£%]/gu, "")
    .replace(/^\((.+)\)$/u, "-$1");
  const numeric = Number(normalized);
  return Number.isFinite(numeric) ? numeric : null;
}

export function ChartView({
  records = [],
  fields,
  state,
  labels,
  appearance,
  summary,
  chartType = "bar",
}: ChartViewProps) {
  const projectedRecords = records.map((record) => {
    const value = batchBValue(record, fields);
    return {
      record,
      label: batchBTitle(record, fields),
      value: chartNumericValue(value),
    };
  });
  const chartData = projectedRecords.flatMap((point) =>
    point.value === null ? [] : [{ label: point.label, value: point.value }],
  );
  const invalidCount = projectedRecords.length - chartData.length;
  const chartMaximum = Math.max(1, ...chartData.map((point) => Math.abs(point.value)));
  const chartTotal = chartData.reduce((total, point) => total + point.value, 0);
  const resolvedState =
    state.status === "ready" && records.length > 0 && chartData.length === 0
      ? {
          status: "error" as const,
          title: labels.invalidBindingTitle ?? "Chart data binding is invalid",
          description: labels.invalidBindingDescription ?? "No current record has a plottable numeric value. Check the field type and aggregation binding.",
        }
      : state;
  const items = projectedRecords.map(({ record, value }) => {
    return (
      <BatchBCard
        key={record.id}
        record={record}
        fields={fields}
        itemRole={recipe.itemRole}
        appearance={appearance}
      >
        <figure
          data-content="chart-point"
          data-chart-value={value ?? undefined}
          data-chart-value-status={value === null ? "invalid" : "valid"}
        >
          {value === null ? (
            <figcaption role="alert">{labels.invalidValue ?? "Invalid value"}</figcaption>
          ) : (
            <><meter min={0} max={chartMaximum} value={Math.max(0, value)} /><figcaption>{String(value)}</figcaption></>
          )}
        </figure>
      </BatchBCard>
    );
  });
  return (
    <BatchBFrame
      recipe={recipe}
      state={resolvedState}
      labels={labels}
      appearance={appearance}
      summary={<>
        {summary}
        {invalidCount > 0 && chartData.length > 0 ? <p role="alert">{labels.invalidRecords ?? `${invalidCount} records have no valid numeric value and were excluded from the chart.`}</p> : null}
        {chartData.length > 0 ? <div
          data-chart-type={chartType}
          data-chart-point-count={chartData.length}
          data-chart-invalid-count={invalidCount}
          data-chart-value-total={chartTotal}
          role="img"
          aria-label={labels.collection ?? labels.title ?? "Chart"}
          className="min-h-64 w-full"
        ><ChartContainer
          config={{ value: { label: labels.value ?? "Value", color: chartColors[0] } }}
          aria-hidden="true"
          className="h-64 w-full"
        >
          {chartType === "line" ? <LineChart {...nonInteractiveChartProps} data={chartData} margin={{ top: 16, right: 16, bottom: 8, left: 8 }}><XAxis dataKey="label" tickLine={false} axisLine={false} /><ChartTooltip content={<ChartTooltipContent />} /><Line dataKey="value" stroke={chartColors[0]} strokeWidth={4} dot={{ r: 5, fill: chartColors[1] }} /></LineChart> : chartType === "donut" ? <PieChart {...nonInteractiveChartProps}><ChartTooltip content={<ChartTooltipContent />} /><Pie {...nonInteractiveChartProps} {...nonInteractivePieProps} data={chartData} dataKey="value" nameKey="label" innerRadius={58} outerRadius={92} paddingAngle={3}>{chartData.map((entry, index) => <Cell key={entry.label} fill={chartColors[index % chartColors.length]} />)}</Pie></PieChart> : chartType === "funnel" ? <FunnelChart {...nonInteractiveChartProps}><ChartTooltip content={<ChartTooltipContent />} /><Funnel {...nonInteractiveChartProps} data={chartData} dataKey="value" nameKey="label" fill={chartColors[1]} stroke={chartColors[0]} /></FunnelChart> : <BarChart {...nonInteractiveChartProps} data={chartData}><XAxis dataKey="label" tickLine={false} axisLine={false} /><ChartTooltip content={<ChartTooltipContent />} /><Bar {...nonInteractiveChartProps} dataKey="value" fill={chartColors[2]} radius={6} /></BarChart>}
        </ChartContainer></div> : null}
      </>}
      items={items}
    />
  );
}

export const chartViewDescriptor = defineBatchBDescriptor(
  recipe,
  [],
  ["Card", "Button", "Badge", "Chart"],
);
