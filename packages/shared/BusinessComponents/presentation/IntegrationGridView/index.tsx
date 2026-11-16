import { AspectRatio } from "@/components/ui/aspect-ratio";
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

export interface IntegrationGridItem {
  readonly id: string;
  readonly name: string;
  readonly description: string;
  readonly category: string;
  readonly status: string;
  readonly iconSrc?: string;
  readonly actionLabel?: string;
}

interface IntegrationActions {
  readonly activate: IntegrationGridItem;
}

export type IntegrationGridViewSlot =
  | PresentationCollectionSlot
  | "grid"
  | "integration"
  | "icon"
  | "status"
  | "action";
export type IntegrationGridViewAppearance = BusinessAppearance<
  "grid" | "compact",
  IntegrationGridViewSlot
>;
export interface IntegrationGridViewProps {
  readonly state: BusinessDataState;
  readonly labels: BusinessLabels;
  readonly items: readonly IntegrationGridItem[];
  readonly permissions: BusinessPermissions<IntegrationActions>;
  readonly onActivate?: (item: IntegrationGridItem) => void;
  readonly appearance?: IntegrationGridViewAppearance;
  readonly slots?: PresentationSlots;
}

export function IntegrationGridView({
  state,
  labels,
  items,
  permissions,
  onActivate,
  appearance,
  slots,
}: IntegrationGridViewProps) {
  const canActivate =
    permissions.actions?.activate === true && onActivate !== undefined;
  const variant = appearance?.variant ?? "grid";

  return (
    <PresentationCollection
      name="IntegrationGridView"
      marker="integration-grid"
      state={state}
      labels={labels}
      appearance={appearance}
      slots={slots}
    >
      <div
        className={businessSlotClassName(
          appearance,
          "grid",
          [
            presentationVariantRecipes.integration[variant],
            resolvePresentationMobileCollectionClassName(appearance),
          ]
            .filter(Boolean)
            .join(" "),
        )}
      >
        {items.map((item) => (
          <Card
            key={item.id}
            data-integration-id={item.id}
            className={businessSlotClassName(appearance, "integration")}
          >
            <CardHeader>
              {item.iconSrc ? (
                <AspectRatio
                  ratio={1}
                  className={businessSlotClassName(
                    appearance,
                    "icon",
                    presentationRecipes.media,
                  )}
                >
                  <img src={item.iconSrc} alt="" />
                </AspectRatio>
              ) : null}
              <CardTitle>{item.name}</CardTitle>
              <div className={presentationRecipes.inline}>
                <Badge variant="outline">{item.category}</Badge>
                <Badge
                  variant="secondary"
                  className={businessSlotClassName(appearance, "status")}
                >
                  {item.status}
                </Badge>
              </div>
            </CardHeader>
            <CardContent>{item.description}</CardContent>
            {canActivate && onActivate ? (
              <CardFooter>
                <Button
                  type="button"
                  variant="outline"
                  data-action="activate"
                  className={businessSlotClassName(appearance, "action")}
                  onClick={() => onActivate(item)}
                >
                  {item.actionLabel ?? labels.activate ?? "Open"}
                </Button>
              </CardFooter>
            ) : null}
          </Card>
        ))}
      </div>
    </PresentationCollection>
  );
}

export const integrationGridViewDescriptor = definePresentationDescriptor({
  name: "IntegrationGridView",
  category: "presentation",
  description: "Connected system identities with category, status, and action.",
  capabilities: ["integration-catalog", "connection-status", "activation"],
  industryTags: ["cross-industry"],
  useWhen: ["Users browse or open connected systems."],
  avoidWhen: ["Connections need a topology graph or installation workflow."],
  variants: ["grid", "compact"],
  baseComponents: ["Card", "Badge", "Button", "AspectRatio"],
  sharedComponents: ["BusinessSurface"],
  actions: ["activate"],
  states: presentationDataStates,
  responsive: ["integration grid collapses to one column"],
  copyRoot: "presentation/IntegrationGridView",
  example: "examples/presentation/IntegrationGridView.tsx",
});
