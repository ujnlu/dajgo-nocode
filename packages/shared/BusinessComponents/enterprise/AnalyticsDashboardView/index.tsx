import { Badge } from "@/components/ui/badge";
import { Button } from "@/components/ui/button";
import { Card, CardContent } from "@/components/ui/card";
import { BusinessSurface } from "../../shared";
import {
  type AnalyticsGovernanceBaseProps,
  assertFiniteAggregateSeries,
  defineAnalyticsGovernanceDescriptor,
  resolveAnalyticsAppearanceClassName,
} from "../shared/analyticsModels";

export interface DashboardMetric {
  readonly id: string;
  readonly label: string;
  readonly suppliedValue: number;
  readonly status: string;
  readonly supportingLabel?: string;
}
export interface AnalyticsDashboardViewActions {
  readonly openMetric: {
    readonly metricId: string;
    readonly expectedValue: number;
    readonly expectedStatus: string;
  };
}
export type AnalyticsDashboardViewVariant = "metric-grid" | "summary-list";
export interface AnalyticsDashboardViewProps
  extends AnalyticsGovernanceBaseProps<
    AnalyticsDashboardViewActions,
    AnalyticsDashboardViewVariant
  > {
  readonly metrics: readonly DashboardMetric[];
}

export function AnalyticsDashboardView({
  metrics,
  state,
  labels,
  permissions,
  actions,
  appearance,
}: AnalyticsDashboardViewProps) {
  assertFiniteAggregateSeries(
    metrics.map((metric) => ({
      id: metric.id,
      label: metric.label,
      value: metric.suppliedValue,
    })),
  );
  const canOpen =
    permissions.actions?.openMetric === true &&
    actions?.custom?.openMetric !== undefined;
  return (
    <BusinessSurface state={state} title={labels.title ?? "Analytics dashboard"}>
      <section
        data-view="AnalyticsDashboardView"
        data-enterprise-task="supplied-metric-dashboard"
        data-layout={appearance?.variant ?? "metric-grid"}
        className={resolveAnalyticsAppearanceClassName(appearance)}
      >
        <ul className="grid gap-3 sm:grid-cols-2 lg:grid-cols-3">
          {metrics.map((metric) => (
            <li key={metric.id}>
              <Card>
                <CardContent className="grid gap-3">
                  <div className="flex items-center justify-between gap-2">
                    <strong>{metric.label}</strong>
                    <Badge variant="outline">{metric.status}</Badge>
                  </div>
                  <data
                    value={metric.suppliedValue}
                    className="text-2xl font-semibold tabular-nums"
                  >
                    {metric.suppliedValue}
                  </data>
                  {metric.supportingLabel ? (
                    <p className="text-sm text-muted-foreground">
                      {metric.supportingLabel}
                    </p>
                  ) : null}
                  {canOpen ? (
                    <Button
                      type="button"
                      variant="outline"
                      data-action="open-metric"
                      onClick={() =>
                        actions?.custom?.openMetric?.({
                          metricId: metric.id,
                          expectedValue: metric.suppliedValue,
                          expectedStatus: metric.status,
                        })
                      }
                    >
                      {labels.open ?? "Open metric"}
                    </Button>
                  ) : null}
                </CardContent>
              </Card>
            </li>
          ))}
        </ul>
      </section>
    </BusinessSurface>
  );
}

export const analyticsDashboardViewDescriptor =
  defineAnalyticsGovernanceDescriptor({
    name: "AnalyticsDashboardView",
    description:
      "A metric dashboard that displays only supplied finite aggregate values.",
    capabilities: ["metric-dashboard", "supplied-aggregates", "metric-status"],
    actions: ["openMetric"],
    variants: ["metric-grid", "summary-list"],
    baseComponents: ["Card", "Badge", "Button"],
    useWhen: "Host-computed metrics need a compact operational overview.",
    avoidWhen: "Metrics still require client-side aggregation.",
  });
