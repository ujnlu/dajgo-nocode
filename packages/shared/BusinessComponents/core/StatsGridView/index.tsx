import type { ReactNode } from "react";
import { Badge } from "@/components/ui/badge";
import { Card, CardContent, CardHeader, CardTitle } from "@/components/ui/card";
import type {
  BusinessAppearance,
  BusinessDataState,
  BusinessLabels,
} from "../../contracts";
import { BusinessSurface } from "../../shared";
import {
  coreDataStates,
  coreRecipes,
  defineCoreDescriptor,
  resolveCoreAppearanceClassName,
} from "../shared";

export interface StatsGridMetric {
  readonly id: string;
  readonly label: string;
  readonly value: ReactNode;
  readonly trend?: ReactNode;
  readonly tone?: "neutral" | "positive" | "warning" | "negative";
}
export type StatsGridViewSlot = "root" | "grid" | "stat" | "value" | "trend";
export type StatsGridViewAppearance = BusinessAppearance<
  "cards" | "compact" | "ranked",
  StatsGridViewSlot
>;
export interface StatsGridViewProps {
  readonly state: BusinessDataState;
  readonly labels: BusinessLabels;
  readonly metrics: readonly StatsGridMetric[];
  readonly appearance?: StatsGridViewAppearance;
}

export function StatsGridView({
  state,
  labels,
  metrics,
  appearance,
}: StatsGridViewProps) {
  const variant = appearance?.variant ?? "cards";
  const gridClassName =
    variant === "compact"
      ? "grid min-w-0 gap-2 sm:grid-cols-2 lg:grid-cols-4"
      : variant === "ranked"
        ? coreRecipes.stack
        : coreRecipes.grid;
  return (
    <BusinessSurface
      state={state}
      title={labels.title ?? "Key metrics"}
      description={labels.description}
      appearance={{
        variant: "inset",
        classNames: { root: resolveCoreAppearanceClassName(appearance) },
      }}
    >
      <div
        data-view="StatsGridView"
        data-variant={variant}
        data-layout={variant}
        className={appearance?.classNames?.grid ?? gridClassName}
      >
        {metrics.map((metric) => (
          <Card key={metric.id} className={appearance?.classNames?.stat}>
            <CardHeader>
              <CardTitle>{metric.label}</CardTitle>
              {metric.tone ? (
                <Badge variant="outline" data-tone={metric.tone}>
                  {labels[metric.tone] ?? metric.tone}
                </Badge>
              ) : null}
            </CardHeader>
            <CardContent>
              <strong className={appearance?.classNames?.value}>{metric.value}</strong>
              {metric.trend ? (
                <span className={appearance?.classNames?.trend}>{metric.trend}</span>
              ) : null}
            </CardContent>
          </Card>
        ))}
      </div>
    </BusinessSurface>
  );
}

export const statsGridViewDescriptor = defineCoreDescriptor({
  name: "StatsGridView",
  category: "core",
  description: "Focused KPI card grid with optional trend and semantic tone.",
  capabilities: ["kpi-grid", "trend-context", "status-tone"],
  industryTags: ["cross-industry"],
  useWhen: ["A compact set of metrics is the primary content."],
  avoidWhen: ["Metrics require multiple charts and operational regions."],
  variants: ["cards", "compact", "ranked"],
  baseComponents: ["Card", "Badge"],
  sharedComponents: ["BusinessSurface"],
  actions: [],
  states: coreDataStates,
  responsive: ["cards collapse to one column"],
  copyRoot: "core/StatsGridView",
  example: "examples/core/StatsGridView.tsx",
});
