import type { BusinessAppearance, BusinessDataState } from "../contracts";
import { resolveBusinessAppearanceRecipe } from "../styles/recipes";

export type PresentationDataState = BusinessDataState["status"];

export interface PresentationComponentDescriptor {
  readonly name: string;
  readonly category: "presentation";
  readonly description: string;
  readonly capabilities: readonly string[];
  readonly industryTags: readonly string[];
  readonly useWhen: readonly string[];
  readonly avoidWhen: readonly string[];
  readonly variants: readonly string[];
  readonly baseComponents: readonly string[];
  readonly sharedComponents: readonly string[];
  readonly actions: readonly string[];
  readonly states: readonly PresentationDataState[];
  readonly responsive: readonly string[];
  readonly copyRoot: `presentation/${string}`;
  readonly example: `examples/presentation/${string}.tsx`;
}

export const presentationDataStates = [
  "ready",
  "loading",
  "empty",
  "error",
  "permission",
] as const satisfies readonly PresentationDataState[];

export function definePresentationDescriptor<
  const TDescriptor extends PresentationComponentDescriptor,
>(descriptor: TDescriptor): TDescriptor {
  return descriptor;
}

export const presentationRecipes = {
  collection: "flex flex-col gap-6",
  compactCollection: "flex flex-col gap-3",
  grid: "grid gap-4 sm:grid-cols-2 lg:grid-cols-3",
  wideGrid: "grid gap-4 md:grid-cols-2 xl:grid-cols-4",
  carouselItem: "basis-full sm:basis-1/2 lg:basis-1/3",
  cardContent: "flex flex-col gap-3",
  inline: "flex flex-wrap items-center gap-3",
  split: "grid gap-6 lg:grid-cols-[minmax(0,2fr)_minmax(16rem,1fr)]",
  comparisonTable: "w-full border-collapse text-left",
  comparisonCell: "border-b p-3 align-top",
  featureList: "flex flex-col gap-2",
  media: "overflow-hidden rounded-md",
  quotation: "text-pretty text-lg",
  schedule: "flex flex-col gap-3",
  scheduleItem: "grid gap-3 sm:grid-cols-[minmax(9rem,auto)_1fr_auto]",
  action: "self-start",
} as const;

export const presentationVariantRecipes = {
  brand: {
    marquee: presentationRecipes.carouselItem,
    grid: presentationRecipes.grid,
  },
  metric: {
    story: presentationRecipes.split,
    cards: presentationRecipes.grid,
  },
  comparison: {
    table: "overflow-x-auto",
    cards: presentationRecipes.grid,
  },
  testimonial: {
    wall: "columns-1 gap-4 sm:columns-2 lg:columns-3",
    carousel: presentationRecipes.carouselItem,
  },
  pricing: {
    tiers: presentationRecipes.grid,
    compact: presentationRecipes.compactCollection,
  },
  faq: {
    single: "mx-auto w-full max-w-3xl",
    split: presentationRecipes.split,
  },
  integration: {
    grid: presentationRecipes.grid,
    compact: presentationRecipes.compactCollection,
  },
  event: {
    agenda: presentationRecipes.schedule,
    cards: presentationRecipes.grid,
  },
} as const;

export const presentationMobileRecipes = {
  stack: "max-sm:flex max-sm:flex-col",
  cards: "max-sm:grid max-sm:grid-cols-1",
  "drill-in":
    "max-sm:flex max-sm:snap-x max-sm:overflow-x-auto max-sm:[&>*]:w-[85%] max-sm:[&>*]:shrink-0 max-sm:[&>*]:snap-start",
} as const;

const presentationRootAppearanceRecipes = {
  density: {
    compact: "gap-3 p-3",
    comfortable: "gap-6 p-6",
    spacious: "gap-10 p-8",
  },
  surface: {
    flat: "bg-transparent",
    outlined: "border bg-background",
    elevated: "border bg-card",
  },
  radius: {
    none: "rounded-none",
    small: "rounded-sm",
    medium: "rounded-md",
    large: "rounded-xl",
  },
  elevation: {
    none: "shadow-none",
    subtle: "shadow-sm",
    overlay: "shadow-lg",
  },
  emphasis: {
    content: "text-foreground",
    status: "ring-1 ring-border",
    action: "ring-2 ring-primary/20",
    media: "overflow-hidden",
  },
} as const;

const presentationImageAppearanceRecipes = {
  none: "",
  cover: "[&_img]:h-full [&_img]:w-full [&_img]:object-cover",
  contain: "[&_img]:h-full [&_img]:w-full [&_img]:object-contain",
  background:
    "relative overflow-hidden [&_img]:absolute [&_img]:inset-0 [&_img]:-z-10 [&_img]:h-full [&_img]:w-full [&_img]:object-cover",
} as const;

const presentationDetailAppearanceRecipes = {
  inline: "relative",
  sheet: "border-l pl-4",
  dialog: "mx-auto max-w-2xl shadow-lg",
  page: "w-full",
} as const;

function joinClassNames(...classNames: readonly (string | undefined)[]): string {
  return classNames.filter(Boolean).join(" ");
}

export function resolvePresentationAppearanceClassNames<
  TVariant extends string,
  TSlot extends string,
>(
  appearance: BusinessAppearance<TVariant, TSlot> | undefined,
): {
  readonly root: string;
  readonly image: string;
  readonly detail: string;
} {
  const semantic = resolveBusinessAppearanceRecipe(appearance ?? {});
  return {
    root: joinClassNames(
      semantic.root,
      appearance?.density === undefined
        ? undefined
        : presentationRootAppearanceRecipes.density[appearance.density],
      appearance?.surface === undefined
        ? undefined
        : presentationRootAppearanceRecipes.surface[appearance.surface],
      appearance?.radius === undefined
        ? undefined
        : presentationRootAppearanceRecipes.radius[appearance.radius],
      appearance?.elevation === undefined
        ? undefined
        : presentationRootAppearanceRecipes.elevation[appearance.elevation],
      appearance?.emphasis === undefined
        ? undefined
        : presentationRootAppearanceRecipes.emphasis[appearance.emphasis],
    ),
    image: joinClassNames(
      semantic.image,
      appearance?.imageTreatment === undefined
        ? undefined
        : presentationImageAppearanceRecipes[appearance.imageTreatment],
    ),
    detail: joinClassNames(
      semantic.detail,
      appearance?.detailPresentation === undefined
        ? undefined
        : presentationDetailAppearanceRecipes[appearance.detailPresentation],
    ),
  };
}

export function resolvePresentationMobileCollectionClassName<
  TVariant extends string,
  TSlot extends string,
>(appearance: BusinessAppearance<TVariant, TSlot> | undefined): string {
  if (appearance?.mobilePresentation === undefined) {
    return "";
  }
  const semantic = resolveBusinessAppearanceRecipe(appearance);
  return joinClassNames(
    semantic.mobile,
    presentationMobileRecipes[appearance.mobilePresentation],
  );
}
