import { Badge } from "@/components/ui/badge";
import { Card, CardContent } from "@/components/ui/card";
import type {
  BusinessAppearance,
  BusinessDataState,
  BusinessLabels,
} from "../../contracts";
import { businessSlotClassName } from "../../shared/businessAppearance";
import {
  PresentationCollection,
  type PresentationCollectionSlot,
  type PresentationSlots,
} from "../PresentationCollection";
import {
  definePresentationDescriptor,
  presentationDataStates,
  presentationRecipes,
  presentationVariantRecipes,
  resolvePresentationMobileCollectionClassName,
} from "../presentation-recipes";

export interface MetricStoryItem {
  readonly id: string;
  readonly label: string;
  readonly value: string | number;
  readonly narrative: string;
  readonly proof?: string;
}

export type MetricStoryViewSlot =
  | PresentationCollectionSlot
  | "metrics"
  | "metric"
  | "value"
  | "label"
  | "narrative"
  | "proof";
export type MetricStoryViewAppearance = BusinessAppearance<
  "story" | "cards",
  MetricStoryViewSlot
>;
export interface MetricStoryViewProps {
  readonly state: BusinessDataState;
  readonly labels: BusinessLabels;
  readonly metrics: readonly MetricStoryItem[];
  readonly appearance?: MetricStoryViewAppearance;
  readonly slots?: PresentationSlots;
}

export function MetricStoryView({
  state,
  labels,
  metrics,
  appearance,
  slots,
}: MetricStoryViewProps) {
  const variant = appearance?.variant ?? "story";

  return (
    <PresentationCollection
      name="MetricStoryView"
      marker="metric-story"
      state={state}
      labels={labels}
      appearance={appearance}
      slots={slots}
    >
      <div
        className={businessSlotClassName(
          appearance,
          "metrics",
          [
            presentationVariantRecipes.metric[variant],
            resolvePresentationMobileCollectionClassName(appearance),
          ]
            .filter(Boolean)
            .join(" "),
        )}
      >
        {metrics.map((metric) => (
          <Card
            key={metric.id}
            data-metric-id={metric.id}
            className={businessSlotClassName(appearance, "metric")}
          >
            <CardContent className={presentationRecipes.cardContent}>
              <dl>
                <div className={presentationRecipes.cardContent}>
                  <dt className={businessSlotClassName(appearance, "label")}>
                  {metric.label}
                  </dt>
                  <dd className={presentationRecipes.cardContent}>
                    <strong
                      className={businessSlotClassName(appearance, "value")}
                    >
                      {metric.value}
                    </strong>
                    <p
                      className={businessSlotClassName(
                        appearance,
                        "narrative",
                      )}
                    >
                      {metric.narrative}
                    </p>
                    {metric.proof ? (
                      <Badge
                        variant="outline"
                        className={businessSlotClassName(appearance, "proof")}
                      >
                        {metric.proof}
                      </Badge>
                    ) : null}
                  </dd>
                </div>
              </dl>
            </CardContent>
          </Card>
        ))}
      </div>
    </PresentationCollection>
  );
}

export const metricStoryViewDescriptor = definePresentationDescriptor({
  name: "MetricStoryView",
  category: "presentation",
  description: "Outcome metrics paired with narrative and supporting proof.",
  capabilities: ["metric-story", "outcome-proof", "narrative-context"],
  industryTags: ["cross-industry"],
  useWhen: ["A small set of outcomes needs explanatory context."],
  avoidWhen: ["Users need a live operational dashboard or dense charting."],
  variants: ["story", "cards"],
  baseComponents: ["Card", "Badge"],
  sharedComponents: ["BusinessSurface"],
  actions: [],
  states: presentationDataStates,
  responsive: ["story split becomes a vertical sequence"],
  copyRoot: "presentation/MetricStoryView",
  example: "examples/presentation/MetricStoryView.tsx",
});
