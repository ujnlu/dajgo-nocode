import { Button } from "@/components/ui/button";
import { Card, CardContent } from "@/components/ui/card";
import { BusinessSurface } from "../../shared";
import {
  type AnalyticsGovernanceBaseProps,
  assertFiniteAggregateSeries,
  defineAnalyticsGovernanceDescriptor,
  resolveAnalyticsAppearanceClassName,
} from "../shared/analyticsModels";

export interface SuppliedTrendPoint {
  readonly id: string;
  readonly label: string;
  readonly suppliedValue: number;
}
export interface SuppliedTrendSeries {
  readonly id: string;
  readonly label: string;
  readonly points: readonly SuppliedTrendPoint[];
}
export interface TrendComparisonViewActions {
  readonly selectSeries: {
    readonly seriesId: string;
    readonly pointIds: readonly string[];
  };
}
export type TrendComparisonViewVariant = "series" | "table";
export interface TrendComparisonViewProps
  extends AnalyticsGovernanceBaseProps<
    TrendComparisonViewActions,
    TrendComparisonViewVariant
  > {
  readonly series: readonly SuppliedTrendSeries[];
}

export function TrendComparisonView({
  series,
  state,
  labels,
  permissions,
  actions,
  appearance,
}: TrendComparisonViewProps) {
  for (const item of series) {
    assertFiniteAggregateSeries(
      item.points.map((point) => ({
        id: point.id,
        label: point.label,
        value: point.suppliedValue,
      })),
    );
  }
  const canSelect =
    permissions.actions?.selectSeries === true &&
    actions?.custom?.selectSeries !== undefined;
  return (
    <BusinessSurface state={state} title={labels.title ?? "Trend comparison"}>
      <section
        data-view="TrendComparisonView"
        data-enterprise-task="supplied-trend-comparison"
        data-layout={appearance?.variant ?? "series"}
        className={resolveAnalyticsAppearanceClassName(appearance)}
      >
        <div className="grid gap-3 md:grid-cols-2">
          {series.map((item) => (
            <Card key={item.id}>
              <CardContent className="grid gap-3">
                <strong>{item.label}</strong>
                <ol className="flex items-end gap-3">
                  {item.points.map((point) => (
                    <li key={point.id} className="grid gap-1">
                      <data value={point.suppliedValue}>
                        {point.suppliedValue}
                      </data>
                      <span className="text-xs text-muted-foreground">
                        {point.label}
                      </span>
                    </li>
                  ))}
                </ol>
                {canSelect ? (
                  <Button
                    type="button"
                    variant="outline"
                    data-action="select-series"
                    onClick={() =>
                      actions?.custom?.selectSeries?.({
                        seriesId: item.id,
                        pointIds: item.points.map(({ id }) => id),
                      })
                    }
                  >
                    {labels.select ?? "Select series"}
                  </Button>
                ) : null}
              </CardContent>
            </Card>
          ))}
        </div>
      </section>
    </BusinessSurface>
  );
}

export const trendComparisonViewDescriptor =
  defineAnalyticsGovernanceDescriptor({
    name: "TrendComparisonView",
    description:
      "Multiple supplied trend series with explicit point identities.",
    capabilities: ["trend-comparison", "supplied-series", "point-identity"],
    actions: ["selectSeries"],
    variants: ["series", "table"],
    baseComponents: ["Card", "Button"],
    useWhen: "Host-computed temporal series need side-by-side comparison.",
    avoidWhen: "Series points require local interpolation or aggregation.",
  });
