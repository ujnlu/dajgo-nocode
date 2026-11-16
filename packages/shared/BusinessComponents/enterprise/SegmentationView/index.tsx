import { Button } from "@/components/ui/button";
import { Card, CardContent } from "@/components/ui/card";
import { BusinessSurface } from "../../shared";
import {
  type AnalyticsGovernanceBaseProps,
  assertFiniteAggregateSeries,
  defineAnalyticsGovernanceDescriptor,
  resolveAnalyticsAppearanceClassName,
} from "../shared/analyticsModels";

export interface SuppliedSegment {
  readonly id: string;
  readonly label: string;
  readonly suppliedCount: number;
  readonly suppliedPercent: number;
}
export interface SegmentationViewActions {
  readonly selectSegment: {
    readonly segmentId: string;
    readonly suppliedCount: number;
    readonly suppliedPercent: number;
  };
}
export type SegmentationViewVariant = "cards" | "distribution";
export interface SegmentationViewProps
  extends AnalyticsGovernanceBaseProps<
    SegmentationViewActions,
    SegmentationViewVariant
  > {
  readonly segments: readonly SuppliedSegment[];
}

export function SegmentationView({
  segments,
  state,
  labels,
  permissions,
  actions,
  appearance,
}: SegmentationViewProps) {
  assertFiniteAggregateSeries(
    segments.flatMap((segment) => [
      {
        id: `${segment.id}-count`,
        label: segment.label,
        value: segment.suppliedCount,
      },
      {
        id: `${segment.id}-percent`,
        label: segment.label,
        value: segment.suppliedPercent,
      },
    ]),
  );
  const canSelect =
    permissions.actions?.selectSegment === true &&
    actions?.custom?.selectSegment !== undefined;
  return (
    <BusinessSurface state={state} title={labels.title ?? "Segmentation"}>
      <section
        data-view="SegmentationView"
        data-enterprise-task="supplied-segmentation"
        data-layout={appearance?.variant ?? "cards"}
        className={resolveAnalyticsAppearanceClassName(appearance)}
      >
        <div className="grid gap-3 sm:grid-cols-2">
          {segments.map((segment) => (
            <Card key={segment.id}>
              <CardContent className="grid gap-3">
                <strong>{segment.label}</strong>
                <div className="flex items-end justify-between gap-3">
                  <data value={segment.suppliedCount}>
                    {segment.suppliedCount}
                  </data>
                  <data value={segment.suppliedPercent}>
                    {segment.suppliedPercent}%
                  </data>
                </div>
                <meter
                  min={0}
                  max={100}
                  value={segment.suppliedPercent}
                  className="w-full"
                />
                {canSelect ? (
                  <Button
                    type="button"
                    variant="outline"
                    data-action="select-segment"
                    onClick={() =>
                      actions?.custom?.selectSegment?.({
                        segmentId: segment.id,
                        suppliedCount: segment.suppliedCount,
                        suppliedPercent: segment.suppliedPercent,
                      })
                    }
                  >
                    {labels.select ?? "Select segment"}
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

export const segmentationViewDescriptor =
  defineAnalyticsGovernanceDescriptor({
    name: "SegmentationView",
    description:
      "Host-supplied segment counts and percentages with stable identities.",
    capabilities: ["segmentation", "supplied-count", "supplied-percent"],
    actions: ["selectSegment"],
    variants: ["cards", "distribution"],
    baseComponents: ["Card", "Button"],
    useWhen: "Precomputed segment distribution needs exploration.",
    avoidWhen: "Membership or percentages require client computation.",
  });
