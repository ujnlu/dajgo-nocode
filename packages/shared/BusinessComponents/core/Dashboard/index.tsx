import { type ReactNode, useState } from "react";
import { Button } from "@/components/ui/button";
import { Card, CardContent, CardHeader, CardTitle } from "@/components/ui/card";
import type {
  BusinessAppearance,
  BusinessComponentProps,
  BusinessRecord,
} from "../../contracts";
import { BusinessSurface } from "../../shared";
import {
  coreDataStates,
  coreRecipes,
  coreRecords,
  defineCoreDescriptor,
  resolveCoreAppearanceClassName,
} from "../shared";

export interface DashboardMetric {
  readonly id: string;
  readonly label: string;
  readonly value: ReactNode;
  readonly context?: ReactNode;
  readonly records?: readonly BusinessRecord[];
}
export interface DashboardRegion {
  readonly id: string;
  readonly label: string;
  readonly content: ReactNode;
}
export type DashboardSlot =
  | "root"
  | "metrics"
  | "metric"
  | "regions"
  | "region";
export type DashboardAppearance = BusinessAppearance<
  "operations" | "executive" | "analytical",
  DashboardSlot
>;
export interface DashboardProps
  extends BusinessComponentProps<
    BusinessRecord,
    { readonly title: string }
  > {
  readonly metrics: readonly DashboardMetric[];
  readonly regions?: readonly DashboardRegion[];
  readonly appearance?: DashboardAppearance;
}

export function Dashboard({
  records,
  fields,
  state,
  labels,
  metrics,
  regions = [],
  appearance,
}: DashboardProps) {
  const [selectedMetricId, setSelectedMetricId] = useState<string | null>(null);
  const variant = appearance?.variant ?? "operations";
  const selectedMetric = metrics.find((metric) => metric.id === selectedMetricId);
  const selectedRecords = coreRecords(selectedMetric?.records ?? records);
  const metricClassName =
    variant === "executive"
      ? "grid min-w-0 gap-6 md:grid-cols-2"
      : variant === "analytical"
        ? "grid min-w-0 gap-3 sm:grid-cols-2 xl:grid-cols-4"
        : coreRecipes.grid;
  return (
    <BusinessSurface
      state={state}
      title={labels.title ?? "Dashboard"}
      description={labels.description}
      appearance={{
        variant: "workspace",
        classNames: { root: resolveCoreAppearanceClassName(appearance) },
      }}
    >
      <div data-view="Dashboard" data-variant={variant} data-layout={variant}>
        <section
          data-result-selector-group="dashboard-metrics"
          aria-label={labels.metrics ?? "Metrics"}
          className={appearance?.classNames?.metrics ?? metricClassName}
        >
          {metrics.map((metric) => (
            <Button
              key={metric.id}
              type="button"
              variant="ghost"
              data-metric-id={metric.id}
              aria-pressed={selectedMetricId === metric.id}
              onClick={() => setSelectedMetricId(metric.id)}
              className="h-auto min-h-11 min-w-0 justify-stretch p-0 text-left"
            >
              <Card className={appearance?.classNames?.metric}>
                <CardHeader>
                  <CardTitle>{metric.label}</CardTitle>
                </CardHeader>
                <CardContent>
                  <strong>{metric.value}</strong>
                  {metric.context ? <p>{metric.context}</p> : null}
                </CardContent>
              </Card>
            </Button>
          ))}
        </section>
        {selectedMetric ? (
          <section
            data-metric-drilldown={selectedMetric.id}
            data-result-region={`metric-${selectedMetric.id}`}
            aria-label={`${selectedMetric.label} details`}
            className="mt-4 rounded-xl border p-4"
          >
            <h3 className="font-semibold">{selectedMetric.label}</h3>
            {selectedRecords.length > 0 ? (
              <ul className="mt-3 grid gap-2">
                {selectedRecords.map((record) => (
                  <li key={record.id} data-record-id={record.id} className="rounded-lg border px-3 py-2">
                    {String(record.values[fields.title] ?? record.id)}
                  </li>
                ))}
              </ul>
            ) : (
              <p data-empty-state="true" className="mt-2 text-sm">No matching records.</p>
            )}
          </section>
        ) : null}
        {regions.length > 0 ? (
          <section
            aria-label={labels.regions ?? "Dashboard regions"}
            className={appearance?.classNames?.regions ?? coreRecipes.grid}
          >
            {regions.map((region) => (
              <Card key={region.id} className={appearance?.classNames?.region}>
                <CardHeader>
                  <CardTitle>{region.label}</CardTitle>
                </CardHeader>
                <CardContent>{region.content}</CardContent>
              </Card>
            ))}
          </section>
        ) : null}
      </div>
    </BusinessSurface>
  );
}

export const dashboardDescriptor = defineCoreDescriptor({
  name: "Dashboard",
  category: "core",
  description: "Operational metric overview with host-composed analytical regions.",
  capabilities: ["metrics", "overview", "region-composition"],
  industryTags: ["cross-industry"],
  useWhen: ["Users need situational awareness before choosing a task."],
  avoidWhen: ["A single action queue or record list is the entire job."],
  variants: ["operations", "executive", "analytical"],
  baseComponents: ["Card"],
  sharedComponents: ["BusinessSurface"],
  actions: [],
  states: coreDataStates,
  responsive: ["metric and region grids collapse progressively"],
  copyRoot: "core/Dashboard",
  example: "examples/core/Dashboard.tsx",
});
