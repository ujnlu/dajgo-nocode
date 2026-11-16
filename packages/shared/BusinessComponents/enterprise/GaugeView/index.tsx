import { Badge } from "@/components/ui/badge";
import { Button } from "@/components/ui/button";
import { Card, CardContent } from "@/components/ui/card";
import { BusinessSurface } from "../../shared";
import {
  type AnalyticsGovernanceBaseProps,
  assertFiniteAggregateSeries,
  defineAnalyticsGovernanceDescriptor,
  isValidSuppliedGaugeRange,
  resolveAnalyticsAppearanceClassName,
} from "../shared/analyticsModels";

export interface SuppliedGauge {
  readonly id: string;
  readonly label: string;
  readonly suppliedValue: number;
  readonly suppliedMinimum: number;
  readonly suppliedMaximum: number;
  readonly status: string;
}
export interface GaugeViewActions {
  readonly selectGauge: {
    readonly gaugeId: string;
    readonly suppliedValue: number;
    readonly suppliedMinimum: number;
    readonly suppliedMaximum: number;
  };
}
export type GaugeViewVariant = "meters" | "cards";
export interface GaugeViewProps
  extends AnalyticsGovernanceBaseProps<GaugeViewActions, GaugeViewVariant> {
  readonly gauges: readonly SuppliedGauge[];
}

export function GaugeView({
  gauges,
  state,
  labels,
  permissions,
  actions,
  appearance,
}: GaugeViewProps) {
  assertFiniteAggregateSeries(
    gauges.flatMap((gauge) => [
      { id: `${gauge.id}-value`, label: gauge.label, value: gauge.suppliedValue },
      { id: `${gauge.id}-min`, label: gauge.label, value: gauge.suppliedMinimum },
      { id: `${gauge.id}-max`, label: gauge.label, value: gauge.suppliedMaximum },
    ]),
  );
  const canSelect =
    permissions.actions?.selectGauge === true &&
    actions?.custom?.selectGauge !== undefined;
  return (
    <BusinessSurface state={state} title={labels.title ?? "Gauges"}>
      <section
        data-view="GaugeView"
        data-enterprise-task="supplied-gauges"
        data-layout={appearance?.variant ?? "meters"}
        className={resolveAnalyticsAppearanceClassName(appearance)}
      >
        <div className="grid gap-3 sm:grid-cols-2">
          {gauges.map((gauge) => {
            const hasValidRange = isValidSuppliedGaugeRange(
              gauge.suppliedMinimum,
              gauge.suppliedMaximum,
              gauge.suppliedValue,
            );
            return (
              <Card key={gauge.id}>
                <CardContent className="grid gap-3">
                  <div className="flex items-center justify-between gap-2">
                    <strong>{gauge.label}</strong>
                    <Badge variant="outline">{gauge.status}</Badge>
                  </div>
                  {hasValidRange ? (
                    <meter
                      aria-label={gauge.label}
                      min={gauge.suppliedMinimum}
                      max={gauge.suppliedMaximum}
                      value={gauge.suppliedValue}
                      className="w-full"
                    />
                  ) : null}
                  <p className="tabular-nums">
                    {gauge.suppliedValue} ({gauge.suppliedMinimum}–{" "}
                    {gauge.suppliedMaximum})
                  </p>
                  {canSelect && hasValidRange ? (
                    <Button
                      type="button"
                      variant="outline"
                      data-action="select-gauge"
                      onClick={() =>
                        actions?.custom?.selectGauge?.({
                          gaugeId: gauge.id,
                          suppliedValue: gauge.suppliedValue,
                          suppliedMinimum: gauge.suppliedMinimum,
                          suppliedMaximum: gauge.suppliedMaximum,
                        })
                      }
                    >
                      {labels.select ?? "Select gauge"}
                    </Button>
                  ) : null}
                </CardContent>
              </Card>
            );
          })}
        </div>
      </section>
    </BusinessSurface>
  );
}

export const gaugeViewDescriptor = defineAnalyticsGovernanceDescriptor({
  name: "GaugeView",
  description:
    "Bounded supplied gauge values rendered without deriving business metrics.",
  capabilities: ["gauge", "supplied-range", "status-display"],
  actions: ["selectGauge"],
  variants: ["meters", "cards"],
  baseComponents: ["Card", "Badge", "Button"],
  useWhen: "Finite current, minimum, and maximum values are supplied.",
  avoidWhen: "The gauge would become the source of an authoritative metric.",
});
