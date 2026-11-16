import { AspectRatio } from "@/components/ui/aspect-ratio";
import { Badge } from "@/components/ui/badge";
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

export interface TestimonialWallItem {
  readonly id: string;
  readonly quote: string;
  readonly attribution: string;
  readonly role: string;
  readonly portraitSrc?: string;
  readonly logoSrc?: string;
  readonly trustLabel?: string;
}

export type TestimonialWallViewSlot =
  | PresentationCollectionSlot
  | "wall"
  | "testimonial"
  | "quote"
  | "attribution"
  | "media"
  | "trust";
export type TestimonialWallViewAppearance = BusinessAppearance<
  "wall" | "carousel",
  TestimonialWallViewSlot
>;
export interface TestimonialWallViewProps {
  readonly state: BusinessDataState;
  readonly labels: BusinessLabels;
  readonly items: readonly TestimonialWallItem[];
  readonly appearance?: TestimonialWallViewAppearance;
  readonly slots?: PresentationSlots;
}

function TestimonialCard({
  item,
  appearance,
}: {
  readonly item: TestimonialWallItem;
  readonly appearance?: TestimonialWallViewAppearance;
}) {
  return (
    <Card
      data-testimonial-id={item.id}
      className={businessSlotClassName(appearance, "testimonial")}
    >
      <CardContent>
        <figure className={presentationRecipes.cardContent}>
          {item.portraitSrc || item.logoSrc ? (
            <AspectRatio
              ratio={3}
              className={businessSlotClassName(
                appearance,
                "media",
                presentationRecipes.media,
              )}
            >
              <img src={item.portraitSrc ?? item.logoSrc} alt="" />
            </AspectRatio>
          ) : null}
          <blockquote
            className={businessSlotClassName(
              appearance,
              "quote",
              presentationRecipes.quotation,
            )}
          >
            <p>{item.quote}</p>
          </blockquote>
          <figcaption
            className={businessSlotClassName(appearance, "attribution")}
          >
            <strong>{item.attribution}</strong>
            <span>{item.role}</span>
          </figcaption>
          {item.trustLabel ? (
            <Badge
              variant="outline"
              className={businessSlotClassName(appearance, "trust")}
            >
              {item.trustLabel}
            </Badge>
          ) : null}
        </figure>
      </CardContent>
    </Card>
  );
}

export function TestimonialWallView({
  state,
  labels,
  items,
  appearance,
  slots,
}: TestimonialWallViewProps) {
  const variant = appearance?.variant ?? "wall";

  return (
    <PresentationCollection
      name="TestimonialWallView"
      marker="testimonial-wall"
      state={state}
      labels={labels}
      appearance={appearance}
      slots={slots}
    >
      {variant === "carousel" ? (
        <Carousel aria-label={labels.collection ?? labels.title ?? "Stories"}>
          <CarouselContent
            className={businessSlotClassName(
              appearance,
              "wall",
              resolvePresentationMobileCollectionClassName(appearance),
            )}
          >
            {items.map((item) => (
              <CarouselItem
                key={item.id}
                className={presentationVariantRecipes.testimonial.carousel}
              >
                <TestimonialCard item={item} appearance={appearance} />
              </CarouselItem>
            ))}
          </CarouselContent>
        </Carousel>
      ) : (
        <ul
          className={businessSlotClassName(
            appearance,
            "wall",
            [
              presentationVariantRecipes.testimonial.wall,
              resolvePresentationMobileCollectionClassName(appearance),
            ]
              .filter(Boolean)
              .join(" "),
          )}
        >
          {items.map((item) => (
            <li key={item.id}>
              <TestimonialCard item={item} appearance={appearance} />
            </li>
          ))}
        </ul>
      )}
    </PresentationCollection>
  );
}

export const testimonialWallViewDescriptor = definePresentationDescriptor({
  name: "TestimonialWallView",
  category: "presentation",
  description: "Accessible quotations with attribution and trust context.",
  capabilities: ["testimonial", "attribution", "trust-proof"],
  industryTags: ["cross-industry"],
  useWhen: ["First-person evidence supports a decision."],
  avoidWhen: ["Claims lack attribution or must be shown as measured metrics."],
  variants: ["wall", "carousel"],
  baseComponents: ["Card", "Carousel", "Badge", "AspectRatio"],
  sharedComponents: ["BusinessSurface"],
  actions: [],
  states: presentationDataStates,
  responsive: ["wall reduces columns on narrow surfaces"],
  copyRoot: "presentation/TestimonialWallView",
  example: "examples/presentation/TestimonialWallView.tsx",
});
