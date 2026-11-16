import { Button } from "@/components/ui/button";
import { Card, CardContent } from "@/components/ui/card";
import { BusinessSurface } from "../../shared";
import {
  type AnalyticsGovernanceBaseProps,
  assertFiniteAggregateSeries,
  defineAnalyticsGovernanceDescriptor,
  resolveAnalyticsAppearanceClassName,
} from "../shared/analyticsModels";

export interface SuppliedWaterfallStep {
  readonly id: string;
  readonly label: string;
  readonly suppliedDelta: number;
  readonly suppliedRunningTotal: number;
}
export interface WaterfallViewActions {
  readonly selectStep: {
    readonly stepId: string;
    readonly suppliedDelta: number;
    readonly suppliedRunningTotal: number;
  };
}
export type WaterfallViewVariant = "steps" | "ledger";
export interface WaterfallViewProps
  extends AnalyticsGovernanceBaseProps<
    WaterfallViewActions,
    WaterfallViewVariant
  > {
  readonly steps: readonly SuppliedWaterfallStep[];
}

export function WaterfallView({
  steps,
  state,
  labels,
  permissions,
  actions,
  appearance,
}: WaterfallViewProps) {
  assertFiniteAggregateSeries(
    steps.flatMap((step) => [
      { id: `${step.id}-delta`, label: step.label, value: step.suppliedDelta },
      {
        id: `${step.id}-total`,
        label: step.label,
        value: step.suppliedRunningTotal,
      },
    ]),
  );
  const canSelect =
    permissions.actions?.selectStep === true &&
    actions?.custom?.selectStep !== undefined;
  return (
    <BusinessSurface state={state} title={labels.title ?? "Waterfall"}>
      <section
        data-view="WaterfallView"
        data-enterprise-task="supplied-waterfall"
        data-layout={appearance?.variant ?? "steps"}
        className={resolveAnalyticsAppearanceClassName(appearance)}
      >
        <ol className="grid gap-3">
          {steps.map((step) => (
            <li key={step.id}>
              <Card>
                <CardContent className="grid grid-cols-[1fr_auto_auto] items-center gap-3">
                  <strong>{step.label}</strong>
                  <data value={step.suppliedDelta}>
                    {step.suppliedDelta >= 0 ? "+" : ""}
                    {step.suppliedDelta}
                  </data>
                  <data value={step.suppliedRunningTotal}>
                    {step.suppliedRunningTotal}
                  </data>
                  {canSelect ? (
                    <Button
                      type="button"
                      variant="ghost"
                      data-action="select-step"
                      onClick={() =>
                        actions?.custom?.selectStep?.({
                          stepId: step.id,
                          suppliedDelta: step.suppliedDelta,
                          suppliedRunningTotal: step.suppliedRunningTotal,
                        })
                      }
                    >
                      {labels.select ?? "Select step"}
                    </Button>
                  ) : null}
                </CardContent>
              </Card>
            </li>
          ))}
        </ol>
      </section>
    </BusinessSurface>
  );
}

export const waterfallViewDescriptor = defineAnalyticsGovernanceDescriptor({
  name: "WaterfallView",
  description:
    "Supplied deltas and running totals shown as an ordered waterfall ledger.",
  capabilities: ["waterfall", "supplied-delta", "supplied-running-total"],
  actions: ["selectStep"],
  variants: ["steps", "ledger"],
  baseComponents: ["Card", "Button"],
  useWhen: "The host supplies every delta and running total.",
  avoidWhen: "The client would need to calculate cumulative values.",
});
