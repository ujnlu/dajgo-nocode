import { Badge } from "@/components/ui/badge";
import { Button } from "@/components/ui/button";
import { Card, CardContent } from "@/components/ui/card";
import { BusinessSurface } from "../../shared";
import {
  defineEnterpriseSalesDescriptor,
  type EnterpriseSalesBaseProps,
  hasValidSalesFacts,
  resolveSalesAppearanceClassName,
  resolveSalesSlotClassName,
} from "../shared/salesModels";

export interface NextBestActionRecommendation {
  readonly id: string;
  readonly title: string;
  readonly rationale: string;
  readonly status: string;
  readonly sourceLabel?: string;
}
interface RecommendationDecision {
  readonly recommendationId: string;
  readonly expectedStatus: string;
}
export interface NextBestActionViewActions {
  readonly accept: RecommendationDecision;
  readonly dismiss: RecommendationDecision;
}
export type NextBestActionViewVariant = "cards" | "focus";
export interface NextBestActionViewProps
  extends EnterpriseSalesBaseProps<
    NextBestActionViewActions,
    NextBestActionViewVariant
  > {
  readonly recommendations: readonly NextBestActionRecommendation[];
}

export function NextBestActionView({
  recommendations,
  state,
  labels,
  permissions,
  actions,
  appearance,
}: NextBestActionViewProps) {
  const allowed = (action: keyof NextBestActionViewActions) =>
    permissions.actions?.[action] === true &&
    actions?.custom?.[action] !== undefined;
  const variant = appearance?.variant ?? "cards";
  return (
    <BusinessSurface state={state} title={labels.title ?? "Next best actions"}>
      <section
        data-view="NextBestActionView"
        data-enterprise-task="recommendation-decision"
        data-layout={variant}
        className={resolveSalesAppearanceClassName(appearance)}
      >
        <div
          className={resolveSalesSlotClassName(
            appearance,
            "content",
            variant === "focus"
              ? "flex flex-col gap-6"
              : "grid gap-4 md:grid-cols-2",
          )}
        >
          {recommendations.map((recommendation) => {
            const payload = {
              recommendationId: recommendation.id,
              expectedStatus: recommendation.status,
            };
            return (
              <Card
                key={recommendation.id}
                data-recommendation-id={recommendation.id}
                className={resolveSalesSlotClassName(appearance, "item")}
              >
                <CardContent className="flex flex-col gap-3">
                  <div className="flex items-center justify-between gap-2">
                    <strong
                      className={resolveSalesSlotClassName(
                        appearance,
                        "heading",
                      )}
                    >
                      {recommendation.title}
                    </strong>
                    <Badge
                      variant="outline"
                      className={resolveSalesSlotClassName(
                        appearance,
                        "status",
                      )}
                    >
                      {recommendation.status}
                    </Badge>
                  </div>
                  <p
                    className={resolveSalesSlotClassName(
                      appearance,
                      "metadata",
                    )}
                  >
                    {recommendation.rationale}
                  </p>
                  {recommendation.sourceLabel ? (
                    <span>{recommendation.sourceLabel}</span>
                  ) : null}
                  <div
                    className={resolveSalesSlotClassName(
                      appearance,
                      "actions",
                      "flex flex-wrap gap-2",
                    )}
                  >
                    {allowed("accept") &&
                    hasValidSalesFacts(
                      recommendation.id,
                      recommendation.title,
                      recommendation.rationale,
                      recommendation.status,
                    ) ? (
                      <Button
                        type="button"
                        size="sm"
                        data-action="accept"
                        className={resolveSalesSlotClassName(
                          appearance,
                          "actions",
                        )}
                        onClick={() => actions?.custom?.accept?.(payload)}
                      >
                        {labels.accept ?? "Accept"}
                      </Button>
                    ) : null}
                    {allowed("dismiss") &&
                    hasValidSalesFacts(
                      recommendation.id,
                      recommendation.title,
                      recommendation.rationale,
                      recommendation.status,
                    ) ? (
                      <Button
                        type="button"
                        size="sm"
                        variant="outline"
                        data-action="dismiss"
                        className={resolveSalesSlotClassName(
                          appearance,
                          "actions",
                        )}
                        onClick={() => actions?.custom?.dismiss?.(payload)}
                      >
                        {labels.dismiss ?? "Dismiss"}
                      </Button>
                    ) : null}
                  </div>
                </CardContent>
              </Card>
            );
          })}
        </div>
      </section>
    </BusinessSurface>
  );
}

export const nextBestActionViewDescriptor =
  defineEnterpriseSalesDescriptor({
    name: "NextBestActionView",
    description:
      "Supplied recommendations with independent accept and dismiss authority.",
    capabilities: ["recommendation-review", "accept", "dismiss"],
    actions: ["accept", "dismiss"],
    requiredInputs: ["state", "labels", "permissions", "recommendations"],
    variants: ["cards", "focus"],
    baseComponents: ["Card", "Badge", "Button"],
    useWhen: "Users decide on host-supplied next-best recommendations.",
    avoidWhen: "Recommendations or expected status are not supplied.",
  });
