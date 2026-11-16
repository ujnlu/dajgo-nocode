import { Bar, BarChart, CartesianGrid, XAxis } from "recharts";
import { Badge } from "@/components/ui/badge";
import { Card, CardContent } from "@/components/ui/card";
import { ChartContainer, ChartTooltip, ChartTooltipContent } from "@/components/ui/chart";
import { businessSlotClassName } from "../shared/businessAppearance";
import type { OperationalComponentDescriptor } from "./descriptor";
import { createOperationalAnalyticsModel } from "./OperationalAnalyticsModel";
import { OperationalActionButtons, OperationalFrame } from "./OperationalFrame";
import { operationalRecipes } from "./operations-recipes";
import type { OperationalActionId, OperationalAnalyticsViewProps } from "./types";

export function OperationalAnalyticsView<TAction extends OperationalActionId>({
  descriptor,
  props,
}: {
  readonly descriptor: OperationalComponentDescriptor<TAction>;
  readonly props: OperationalAnalyticsViewProps<TAction>;
}) {
  const model = createOperationalAnalyticsModel(props.metrics);
  const variant = props.appearance?.variant ?? "scorecards";
  const hasNumericMetrics = model.metrics.some(
    (metric) => typeof metric.value === "number" && Number.isFinite(metric.value),
  );
  const hasMetricAction = descriptor.actions.some(
    (action) =>
      props.permissions.actions?.[action.id] === true &&
      props.actions?.custom?.[action.id] !== undefined,
  );
  return (
    <OperationalFrame
      descriptor={descriptor}
      state={props.state}
      labels={props.labels}
      appearance={props.appearance}
    >
      {hasNumericMetrics ? <ChartContainer
        data-operational-analytics-chart
        aria-label={props.labels.collection ?? props.labels.title ?? "Operational metrics"}
        config={{ value: { label: props.labels.value ?? "Value", color: "var(--primary)" } }}
        className="min-h-48 w-full"
      >
        <BarChart data={[...model.metrics]} accessibilityLayer>
          <CartesianGrid vertical={false} />
          <XAxis dataKey="label" tickLine={false} axisLine={false} />
          <ChartTooltip content={<ChartTooltipContent />} />
          <Bar dataKey="value" fill="var(--color-value)" radius={4} />
        </BarChart>
      </ChartContainer> : null}
      <dl
          data-operational-analytics
          data-layout={variant}
          className={businessSlotClassName(
            props.appearance,
            "collection",
            variant === "comparison"
              ? operationalRecipes.analyticsComparison
              : operationalRecipes.analyticsScorecards,
          )}
        >
        {model.metrics.map((metric) => (
          <Card key={metric.id} data-metric-id={metric.id} data-metric-mode={hasMetricAction ? "drilldown" : "static"}>
            <CardContent className={operationalRecipes.item}>
              <dt>{metric.label}</dt>
              {metric.status && typeof metric.value === "string" ? null : (
                <dd>{String(metric.value)}</dd>
              )}
              {metric.status ? (
                <Badge variant="outline">{metric.status}</Badge>
              ) : null}
              {metric.description ? <p>{metric.description}</p> : null}
              <OperationalActionButtons
                descriptor={descriptor}
                permissions={props.permissions}
                actions={props.actions}
                facts={{
                  itemId: metric.id,
                  expectedState: metric.status,
                }}
                appearance={props.appearance}
              />
            </CardContent>
          </Card>
        ))}
      </dl>
    </OperationalFrame>
  );
}

