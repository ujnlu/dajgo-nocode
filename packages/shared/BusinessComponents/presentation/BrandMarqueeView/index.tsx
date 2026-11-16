import { AspectRatio } from "@/components/ui/aspect-ratio";
import { Badge } from "@/components/ui/badge";
import { Button } from "@/components/ui/button";
import { Card, CardContent } from "@/components/ui/card";
import {
  Carousel,
  CarouselContent,
  CarouselItem,
} from "@/components/ui/carousel";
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

export interface BrandMarqueeItem {
  readonly id: string;
  readonly name: string;
  readonly mark?: string;
  readonly logoSrc?: string;
  readonly href?: string;
}

interface BrandMarqueeActions {
  readonly activate: BrandMarqueeItem;
}

export type BrandMarqueeViewSlot =
  | PresentationCollectionSlot
  | "track"
  | "item"
  | "logo"
  | "name"
  | "action";
export type BrandMarqueeViewAppearance = BusinessAppearance<
  "marquee" | "grid",
  BrandMarqueeViewSlot
>;
export interface BrandMarqueeViewProps {
  readonly state: BusinessDataState;
  readonly labels: BusinessLabels;
  readonly items: readonly BrandMarqueeItem[];
  readonly permissions: BusinessPermissions<BrandMarqueeActions>;
  readonly onActivate?: (item: BrandMarqueeItem) => void;
  readonly appearance?: BrandMarqueeViewAppearance;
  readonly slots?: PresentationSlots;
}

function BrandCard({
  item,
  canActivate,
  actionLabel,
  onActivate,
  appearance,
}: {
  readonly item: BrandMarqueeItem;
  readonly canActivate: boolean;
  readonly actionLabel: string;
  readonly onActivate?: (item: BrandMarqueeItem) => void;
  readonly appearance?: BrandMarqueeViewAppearance;
}) {
  return (
    <Card
      data-brand-id={item.id}
      className={businessSlotClassName(appearance, "item")}
    >
      <CardContent
        className={businessSlotClassName(
          appearance,
          "track",
          presentationRecipes.cardContent,
        )}
      >
        {item.logoSrc ? (
          <AspectRatio
            ratio={3}
            className={businessSlotClassName(
              appearance,
              "logo",
              presentationRecipes.media,
            )}
          >
            <img src={item.logoSrc} alt="" />
          </AspectRatio>
        ) : item.mark ? (
          <Badge variant="outline">{item.mark}</Badge>
        ) : null}
        <strong className={businessSlotClassName(appearance, "name")}>
          {item.name}
        </strong>
        {canActivate && onActivate ? (
          item.href ? (
            <Button
              asChild
              variant="outline"
              className={businessSlotClassName(appearance, "action")}
            >
              <a
                href={item.href}
                data-action="activate"
                onClick={(event) => {
                  event.preventDefault();
                  onActivate(item);
                }}
              >
                {actionLabel}
              </a>
            </Button>
          ) : (
            <Button
              type="button"
              variant="outline"
              data-action="activate"
              className={businessSlotClassName(appearance, "action")}
              onClick={() => onActivate(item)}
            >
              {actionLabel}
            </Button>
          )
        ) : null}
      </CardContent>
    </Card>
  );
}

export function BrandMarqueeView({
  state,
  labels,
  items,
  permissions,
  onActivate,
  appearance,
  slots,
}: BrandMarqueeViewProps) {
  const canActivate =
    permissions.actions?.activate === true && onActivate !== undefined;
  const variant = appearance?.variant ?? "marquee";
  const cards = items.map((item) => (
    <BrandCard
      key={item.id}
      item={item}
      canActivate={canActivate}
      actionLabel={labels.activate ?? "Open"}
      onActivate={onActivate}
      appearance={appearance}
    />
  ));

  return (
    <PresentationCollection
      name="BrandMarqueeView"
      marker="brand-marquee"
      state={state}
      labels={labels}
      appearance={appearance}
      slots={slots}
    >
      {variant === "marquee" ? (
        <Carousel aria-label={labels.collection ?? labels.title ?? "Brands"}>
          <CarouselContent
            className={businessSlotClassName(
              appearance,
              "track",
              resolvePresentationMobileCollectionClassName(appearance),
            )}
          >
            {items.map((item) => (
              <CarouselItem
                key={item.id}
                className={presentationVariantRecipes.brand.marquee}
              >
                <BrandCard
                  item={item}
                  canActivate={canActivate}
                  actionLabel={labels.activate ?? "Open"}
                  onActivate={onActivate}
                  appearance={appearance}
                />
              </CarouselItem>
            ))}
          </CarouselContent>
        </Carousel>
      ) : (
        <div
          className={businessSlotClassName(
            appearance,
            "track",
            [
              presentationVariantRecipes.brand.grid,
              resolvePresentationMobileCollectionClassName(appearance),
            ]
              .filter(Boolean)
              .join(" "),
          )}
        >
          {cards}
        </div>
      )}
    </PresentationCollection>
  );
}

export const brandMarqueeViewDescriptor = definePresentationDescriptor({
  name: "BrandMarqueeView",
  category: "presentation",
  description: "Partner and brand identities in a marquee or compact grid.",
  capabilities: ["brand-identity", "partner-proof", "activation"],
  industryTags: ["cross-industry"],
  useWhen: ["Recognizable partner identities provide trust or navigation."],
  avoidWhen: ["The content is a product catalog with detailed records."],
  variants: ["marquee", "grid"],
  baseComponents: ["Card", "Carousel", "Badge", "Button", "AspectRatio"],
  sharedComponents: ["BusinessSurface"],
  actions: ["activate"],
  states: presentationDataStates,
  responsive: ["marquee items reduce their basis", "grid collapses to one column"],
  copyRoot: "presentation/BrandMarqueeView",
  example: "examples/presentation/BrandMarqueeView.tsx",
});
