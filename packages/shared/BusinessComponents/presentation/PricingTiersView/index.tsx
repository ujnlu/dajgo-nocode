import { Badge } from "@/components/ui/badge";
import { Button } from "@/components/ui/button";
import {
  Card,
  CardContent,
  CardFooter,
  CardHeader,
  CardTitle,
} from "@/components/ui/card";
import type {
  BusinessAppearance,
  BusinessDataState,
  BusinessLabels,
  BusinessPermissions,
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

export interface PricingTier {
  readonly id: string;
  readonly name: string;
  readonly price: string;
  readonly period: string;
  readonly description?: string;
  readonly features: readonly string[];
  readonly recommended?: boolean;
  readonly ctaLabel: string;
}

interface PricingActions {
  readonly choose: PricingTier;
}

export type PricingTiersViewSlot =
  | PresentationCollectionSlot
  | "tiers"
  | "tier"
  | "price"
  | "features"
  | "action";
export type PricingTiersViewAppearance = BusinessAppearance<
  "tiers" | "compact",
  PricingTiersViewSlot
>;
export interface PricingTiersViewProps {
  readonly state: BusinessDataState;
  readonly labels: BusinessLabels;
  readonly tiers: readonly PricingTier[];
  readonly permissions: BusinessPermissions<PricingActions>;
  readonly selectedId?: string;
  readonly onChoose?: (tier: PricingTier) => void;
  readonly appearance?: PricingTiersViewAppearance;
  readonly slots?: PresentationSlots;
}

export function PricingTiersView({
  state,
  labels,
  tiers,
  permissions,
  selectedId,
  onChoose,
  appearance,
  slots,
}: PricingTiersViewProps) {
  const canChoose =
    permissions.actions?.choose === true && onChoose !== undefined;
  const variant = appearance?.variant ?? "tiers";

  return (
    <PresentationCollection
      name="PricingTiersView"
      marker="pricing-tiers"
      state={state}
      labels={labels}
      appearance={appearance}
      slots={slots}
    >
      <div
        className={businessSlotClassName(
          appearance,
          "tiers",
          [
            presentationVariantRecipes.pricing[variant],
            resolvePresentationMobileCollectionClassName(appearance),
          ]
            .filter(Boolean)
            .join(" "),
        )}
      >
        {tiers.map((tier) => (
          <Card
            key={tier.id}
            data-tier-id={tier.id}
            data-selected={selectedId === tier.id || undefined}
            className={businessSlotClassName(appearance, "tier")}
          >
            <CardHeader>
              <CardTitle>{tier.name}</CardTitle>
              {tier.recommended ? (
                <Badge>{labels.recommended ?? "Recommended"}</Badge>
              ) : null}
              {tier.description ? <p>{tier.description}</p> : null}
            </CardHeader>
            <CardContent className={presentationRecipes.cardContent}>
              <p className={businessSlotClassName(appearance, "price")}>
                <strong>{tier.price}</strong>
                <span> / {tier.period}</span>
              </p>
              <ul
                className={businessSlotClassName(
                  appearance,
                  "features",
                  presentationRecipes.featureList,
                )}
              >
                {tier.features.map((feature) => (
                  <li key={feature}>{feature}</li>
                ))}
              </ul>
            </CardContent>
            {canChoose && onChoose ? (
              <CardFooter>
                <Button
                  type="button"
                  data-action="choose"
                  aria-pressed={selectedId === tier.id}
                  className={businessSlotClassName(appearance, "action")}
                  onClick={() => onChoose(tier)}
                >
                  {tier.ctaLabel}
                </Button>
              </CardFooter>
            ) : null}
          </Card>
        ))}
      </div>
    </PresentationCollection>
  );
}

export const pricingTiersViewDescriptor = definePresentationDescriptor({
  name: "PricingTiersView",
  category: "presentation",
  description: "Plans with explicit prices, periods, features, and gated CTA.",
  capabilities: ["pricing", "plan-features", "plan-selection"],
  industryTags: ["cross-industry"],
  useWhen: ["Users choose among plans with explicit commercial terms."],
  avoidWhen: ["Pricing requires a configurable quote or transactional cart."],
  variants: ["tiers", "compact"],
  baseComponents: ["Card", "Badge", "Button"],
  sharedComponents: ["BusinessSurface"],
  actions: ["choose"],
  states: presentationDataStates,
  responsive: ["tier cards collapse to a vertical sequence"],
  copyRoot: "presentation/PricingTiersView",
  example: "examples/presentation/PricingTiersView.tsx",
});
