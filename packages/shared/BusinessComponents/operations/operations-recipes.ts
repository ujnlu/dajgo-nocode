import type { BusinessAppearance } from "../contracts";
import { resolveBusinessAppearanceRecipe } from "../styles/recipes";
import type {
  OperationalFamily,
  OperationalSlot,
} from "./types";

export const operationalRecipes = {
  root: "flex flex-col gap-4",
  item: "flex flex-col gap-3",
  heading: "flex flex-wrap items-center justify-between gap-2",
  metadata: "flex flex-wrap items-center gap-2 text-sm text-muted-foreground",
  actions: "flex flex-wrap gap-2",
  queueInbox: "flex flex-col gap-3",
  queueBoard: "grid gap-4 md:grid-cols-2 xl:grid-cols-3",
  timelineStream: "flex flex-col gap-4 border-s ps-4",
  timelineCompact: "flex flex-col gap-2",
  graphNetwork: "grid gap-4 sm:grid-cols-2 lg:grid-cols-3",
  graphHierarchy: "flex flex-col gap-3",
  analyticsScorecards: "grid gap-4 sm:grid-cols-2 xl:grid-cols-4",
  analyticsComparison: "grid gap-3 md:grid-cols-2",
  scheduleTimeline: "flex flex-col gap-4 border-s ps-4",
  scheduleMatrix: "w-full min-w-max",
  compositeSummary: "grid gap-3 sm:grid-cols-2",
  compositeWorkspace: "grid gap-4 lg:grid-cols-[minmax(0,2fr)_minmax(16rem,1fr)]",
  mobileStack: "max-sm:flex max-sm:flex-col",
  mobileCards: "max-sm:grid max-sm:grid-cols-1",
  mobileDrillIn:
    "max-sm:flex max-sm:snap-x max-sm:overflow-x-auto max-sm:[&>*]:w-[85%] max-sm:[&>*]:shrink-0",
} as const;

const densityClasses = {
  compact: "gap-3 p-3",
  comfortable: "gap-4 p-4",
  spacious: "gap-6 p-6",
} as const;
const surfaceClasses = {
  flat: "bg-transparent",
  outlined: "border bg-background",
  elevated: "border bg-card",
} as const;
const radiusClasses = {
  none: "rounded-none",
  small: "rounded-sm",
  medium: "rounded-md",
  large: "rounded-xl",
} as const;
const elevationClasses = {
  none: "shadow-none",
  subtle: "shadow-sm",
  overlay: "shadow-xl",
} as const;
const emphasisClasses = {
  content: "text-foreground",
  status: "border-s-4 border-s-primary",
  action: "ring-1 ring-primary/30",
  media: "overflow-hidden",
} as const;
const imageClasses = {
  none: "[&_img]:hidden",
  cover: "[&_img]:h-full [&_img]:w-full [&_img]:object-cover",
  contain: "[&_img]:h-full [&_img]:w-full [&_img]:object-contain",
  background: "relative [&_img]:absolute [&_img]:inset-0 [&_img]:-z-10",
} as const;
const detailClasses = {
  inline: "[&_[data-detail]]:static",
  sheet:
    "[&_[data-detail]]:fixed [&_[data-detail]]:inset-y-0 [&_[data-detail]]:end-0",
  dialog: "[&_[data-detail]]:fixed [&_[data-detail]]:inset-1/2",
  page: "[&_[data-detail]]:min-h-screen",
} as const;

const familyModels: Record<OperationalFamily, string> = {
  queue: "OperationalQueueModel",
  timeline: "OperationalTimelineModel",
  graph: "OperationalGraphModel",
  analytics: "OperationalAnalyticsModel",
  schedule: "OperationalScheduleModel",
  composite: "OperationalCompositeRecipe",
};

export function operationalSharedModel(family: OperationalFamily): string {
  return familyModels[family];
}

export function resolveOperationalAppearanceClassName(
  appearance: BusinessAppearance<string, OperationalSlot> | undefined,
): string {
  const semantic = resolveBusinessAppearanceRecipe(appearance ?? {});
  const mobile =
    appearance?.mobilePresentation === "stack"
      ? operationalRecipes.mobileStack
      : appearance?.mobilePresentation === "cards"
        ? operationalRecipes.mobileCards
        : appearance?.mobilePresentation === "drill-in"
          ? operationalRecipes.mobileDrillIn
          : "";
  const bounded = [
    appearance?.density === undefined
      ? undefined
      : densityClasses[appearance.density],
    appearance?.surface === undefined
      ? undefined
      : surfaceClasses[appearance.surface],
    appearance?.radius === undefined
      ? undefined
      : radiusClasses[appearance.radius],
    appearance?.elevation === undefined
      ? undefined
      : elevationClasses[appearance.elevation],
    appearance?.emphasis === undefined
      ? undefined
      : emphasisClasses[appearance.emphasis],
    appearance?.imageTreatment === undefined
      ? undefined
      : imageClasses[appearance.imageTreatment],
    appearance?.detailPresentation === undefined
      ? undefined
      : detailClasses[appearance.detailPresentation],
  ];
  return [
    semantic.root,
    semantic.image,
    semantic.detail,
    semantic.mobile,
    ...bounded,
    mobile,
  ]
    .filter(Boolean)
    .join(" ");
}
