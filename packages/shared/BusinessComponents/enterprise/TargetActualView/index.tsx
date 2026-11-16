import { Button } from "@/components/ui/button";
import { Card, CardContent } from "@/components/ui/card";
import { BusinessSurface } from "../../shared";
import {
  type AnalyticsGovernanceBaseProps,
  assertFiniteAggregateSeries,
  defineAnalyticsGovernanceDescriptor,
  resolveAnalyticsAppearanceClassName,
} from "../shared/analyticsModels";

export interface SuppliedTargetActual {
  readonly id: string;
  readonly label: string;
  readonly suppliedTarget: number;
  readonly suppliedActual: number;
  readonly suppliedVariance: number;
}
export interface TargetActualViewActions {
  readonly selectTarget: {
    readonly itemId: string;
    readonly suppliedTarget: number;
    readonly suppliedActual: number;
    readonly suppliedVariance: number;
  };
}
export type TargetActualViewVariant = "cards" | "rows";
export interface TargetActualViewProps
  extends AnalyticsGovernanceBaseProps<
    TargetActualViewActions,
    TargetActualViewVariant
  > {
  readonly items: readonly SuppliedTargetActual[];
}

export function TargetActualView({
  items,
  state,
  labels,
  permissions,
  actions,
  appearance,
}: TargetActualViewProps) {
  assertFiniteAggregateSeries(
    items.flatMap((item) => [
      { id: `${item.id}-target`, label: item.label, value: item.suppliedTarget },
      { id: `${item.id}-actual`, label: item.label, value: item.suppliedActual },
      {
        id: `${item.id}-variance`,
        label: item.label,
        value: item.suppliedVariance,
      },
    ]),
  );
  const canSelect =
    permissions.actions?.selectTarget === true &&
    actions?.custom?.selectTarget !== undefined;
  return (
    <BusinessSurface state={state} title={labels.title ?? "Target and actual"}>
      <section
        data-view="TargetActualView"
        data-enterprise-task="supplied-target-actual"
        data-layout={appearance?.variant ?? "cards"}
        className={resolveAnalyticsAppearanceClassName(appearance)}
      >
        <div className="grid gap-3 md:grid-cols-2">
          {items.map((item) => (
            <Card key={item.id}>
              <CardContent className="grid gap-3">
                <strong>{item.label}</strong>
                <dl className="grid grid-cols-3 gap-2">
                  <div>
                    <dt>{labels.target ?? "Target"}</dt>
                    <dd>{item.suppliedTarget}</dd>
                  </div>
                  <div>
                    <dt>{labels.actual ?? "Actual"}</dt>
                    <dd>{item.suppliedActual}</dd>
                  </div>
                  <div>
                    <dt>{labels.variance ?? "Variance"}</dt>
                    <dd>{item.suppliedVariance}</dd>
                  </div>
                </dl>
                {canSelect ? (
                  <Button
                    type="button"
                    variant="outline"
                    data-action="select-target"
                    onClick={() =>
                      actions?.custom?.selectTarget?.({
                        itemId: item.id,
                        suppliedTarget: item.suppliedTarget,
                        suppliedActual: item.suppliedActual,
                        suppliedVariance: item.suppliedVariance,
                      })
                    }
                  >
                    {labels.select ?? "Select target"}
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

export const targetActualViewDescriptor =
  defineAnalyticsGovernanceDescriptor({
    name: "TargetActualView",
    description:
      "Supplied target, actual, and variance facts without client derivation.",
    capabilities: ["target-actual", "supplied-variance", "comparison"],
    actions: ["selectTarget"],
    variants: ["cards", "rows"],
    baseComponents: ["Card", "Button"],
    useWhen: "All three comparison values are supplied by the host.",
    avoidWhen: "Variance would need to be computed in the view.",
  });
