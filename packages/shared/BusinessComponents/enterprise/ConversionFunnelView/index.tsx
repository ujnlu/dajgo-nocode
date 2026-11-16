import { Button } from "@/components/ui/button";
import { Card, CardContent } from "@/components/ui/card";
import { BusinessSurface } from "../../shared";
import {
  defineEnterpriseSalesDescriptor,
  type EnterpriseSalesBaseProps,
  formatFiniteSalesNumber,
  hasValidSalesFacts,
  resolveSalesAppearanceClassName,
  resolveSalesSlotClassName,
} from "../shared/salesModels";

export interface ConversionStage {
  readonly id: string;
  readonly label: string;
  readonly suppliedCount: number;
  readonly suppliedRate?: number;
}
export interface ConversionFunnelViewActions {
  readonly selectStage: { readonly stageId: string };
}
export type ConversionFunnelViewVariant = "steps" | "bars";
export interface ConversionFunnelViewProps
  extends EnterpriseSalesBaseProps<
    ConversionFunnelViewActions,
    ConversionFunnelViewVariant
  > {
  readonly stages: readonly ConversionStage[];
}

export function ConversionFunnelView({
  stages,
  state,
  labels,
  permissions,
  actions,
  appearance,
}: ConversionFunnelViewProps) {
  const canSelect =
    permissions.actions?.selectStage === true &&
    actions?.custom?.selectStage !== undefined;
  const variant = appearance?.variant ?? "steps";
  const selectButton = (stage: ConversionStage) =>
    canSelect &&
    hasValidSalesFacts(stage.id, stage.label) &&
    Number.isFinite(stage.suppliedCount) &&
    stage.suppliedCount >= 0 &&
    (stage.suppliedRate === undefined ||
      (Number.isFinite(stage.suppliedRate) &&
        stage.suppliedRate >= 0 &&
        stage.suppliedRate <= 100)) ? (
      <Button
        type="button"
        size="sm"
        variant="outline"
        data-action="select-stage"
        className={resolveSalesSlotClassName(appearance, "actions")}
        onClick={() =>
          actions?.custom?.selectStage?.({ stageId: stage.id })
        }
      >
        {labels.select ?? "Inspect stage"}
      </Button>
    ) : null;
  return (
    <BusinessSurface state={state} title={labels.title ?? "Conversion funnel"}>
      <section
        data-view="ConversionFunnelView"
        data-enterprise-task="supplied-conversion-stages"
        data-layout={variant}
        className={resolveSalesAppearanceClassName(appearance)}
      >
        <ol
          className={resolveSalesSlotClassName(
            appearance,
            "content",
            variant === "bars"
              ? "flex flex-col gap-4"
              : "grid gap-4 md:grid-cols-2 xl:grid-cols-4",
          )}
        >
          {stages.map((stage) => (
            <li
              key={stage.id}
              data-stage-id={stage.id}
              className={resolveSalesSlotClassName(appearance, "item")}
            >
              <Card>
                <CardContent className="flex flex-col gap-2">
                  <strong
                    className={resolveSalesSlotClassName(
                      appearance,
                      "heading",
                    )}
                  >
                    {stage.label}
                  </strong>
                  <output
                    data-supplied-count={stage.suppliedCount}
                    className={resolveSalesSlotClassName(
                      appearance,
                      "metadata",
                    )}
                  >
                    {formatFiniteSalesNumber(stage.suppliedCount)}
                  </output>
                  {stage.suppliedRate === undefined ? null : (
                    variant === "bars" &&
                    Number.isFinite(stage.suppliedRate) &&
                    stage.suppliedRate >= 0 &&
                    stage.suppliedRate <= 100 ? (
                      <meter
                        min={0}
                        max={100}
                        value={stage.suppliedRate}
                        data-supplied-rate={stage.suppliedRate}
                        aria-label={`${stage.label}: ${
                          labels.rate ?? "Conversion rate"
                        }`}
                        className={resolveSalesSlotClassName(
                          appearance,
                          "status",
                        )}
                      >
                        {stage.suppliedRate}
                      </meter>
                    ) : (
                      <span
                        data-supplied-rate={stage.suppliedRate}
                        className={resolveSalesSlotClassName(
                          appearance,
                          "status",
                        )}
                      >
                        {formatFiniteSalesNumber(stage.suppliedRate)}
                      </span>
                    )
                  )}
                  {selectButton(stage)}
                </CardContent>
              </Card>
            </li>
          ))}
        </ol>
      </section>
    </BusinessSurface>
  );
}

export const conversionFunnelViewDescriptor =
  defineEnterpriseSalesDescriptor({
    name: "ConversionFunnelView",
    description: "Supplied conversion counts and rates by declared stage.",
    capabilities: ["conversion-stages", "supplied-counts", "stage-selection"],
    actions: ["selectStage"],
    requiredInputs: ["state", "labels", "permissions", "stages"],
    variants: ["steps", "bars"],
    baseComponents: ["Card", "Button"],
    useWhen: "Precomputed conversion stages need comparison.",
    avoidWhen: "Counts or rates still need client aggregation.",
  });
