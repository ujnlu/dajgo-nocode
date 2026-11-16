import type { BusinessAppearance } from "../contracts/appearance";

type AppearanceValue<TKey extends keyof BusinessAppearance> = NonNullable<
  BusinessAppearance[TKey]
>;

export const businessAppearanceRecipes = {
  width: {
    full: "business-width-full w-full max-w-none",
    wide: "business-width-wide mx-auto w-full max-w-6xl",
    standard: "business-width-standard mx-auto w-full max-w-4xl",
    narrow: "business-width-narrow mx-auto w-full max-w-2xl",
  } satisfies Record<AppearanceValue<"width">, string>,
  density: {
    compact: "business-density-compact gap-3 p-3",
    comfortable: "business-density-comfortable gap-4 p-4",
    spacious: "business-density-spacious gap-6 p-6",
  } satisfies Record<AppearanceValue<"density">, string>,
  surface: {
    flat: "business-surface-flat border-transparent bg-transparent shadow-none",
    outlined: "business-surface-outlined border border-border bg-card shadow-none",
    elevated: "business-surface-elevated border-transparent bg-card shadow-md",
  } satisfies Record<AppearanceValue<"surface">, string>,
  radius: {
    none: "business-radius-none rounded-none",
    small: "business-radius-small rounded-sm",
    medium: "business-radius-medium rounded-lg",
    large: "business-radius-large rounded-xl",
  } satisfies Record<AppearanceValue<"radius">, string>,
  elevation: {
    none: "business-elevation-none shadow-none",
    subtle: "business-elevation-subtle shadow-sm",
    overlay: "business-elevation-overlay shadow-xl",
  } satisfies Record<AppearanceValue<"elevation">, string>,
  emphasis: {
    content: "business-emphasis-content text-foreground",
    status: "business-emphasis-status [&_[data-tone]]:font-semibold",
    action: "business-emphasis-action [&_[data-slot=button]]:font-semibold",
    media: "business-emphasis-media [&_img]:contrast-[1.02]",
  } satisfies Record<AppearanceValue<"emphasis">, string>,
  imageTreatment: {
    none: "business-image-none [&_img]:hidden",
    cover: "business-image-cover [&_img]:h-full [&_img]:w-full [&_img]:object-cover",
    contain: "business-image-contain [&_img]:h-full [&_img]:w-full [&_img]:object-contain",
    background: "business-image-background relative overflow-hidden [&_img]:absolute [&_img]:inset-0 [&_img]:-z-10 [&_img]:h-full [&_img]:w-full [&_img]:object-cover",
  } satisfies Record<AppearanceValue<"imageTreatment">, string>,
  detailPresentation: {
    inline: "business-detail-inline [&_[data-detail]]:static",
    sheet: "business-detail-sheet [&_[data-detail]]:fixed [&_[data-detail]]:inset-y-0 [&_[data-detail]]:end-0",
    dialog: "business-detail-dialog [&_[data-detail]]:fixed [&_[data-detail]]:inset-1/2",
    page: "business-detail-page [&_[data-detail]]:min-h-screen",
  } satisfies Record<AppearanceValue<"detailPresentation">, string>,
  mobilePresentation: {
    stack: "business-mobile-stack max-sm:flex max-sm:flex-col",
    cards: "business-mobile-cards max-sm:grid max-sm:grid-cols-1",
    "drill-in": "business-mobile-drill-in max-sm:block max-sm:[&_[data-secondary-pane]]:hidden",
  } satisfies Record<AppearanceValue<"mobilePresentation">, string>,
} as const;

export interface ResolvedBusinessAppearanceRecipe {
  readonly root: string;
  readonly image: string;
  readonly detail: string;
  readonly mobile: string;
}

export function resolveBusinessAppearanceRecipe(
  appearance: BusinessAppearance,
): ResolvedBusinessAppearanceRecipe {
  const rootClasses = [
    appearance.width === undefined
      ? undefined
      : businessAppearanceRecipes.width[appearance.width],
    appearance.density === undefined
      ? undefined
      : businessAppearanceRecipes.density[appearance.density],
    appearance.surface === undefined
      ? undefined
      : businessAppearanceRecipes.surface[appearance.surface],
    appearance.radius === undefined
      ? undefined
      : businessAppearanceRecipes.radius[appearance.radius],
    appearance.elevation === undefined
      ? undefined
      : businessAppearanceRecipes.elevation[appearance.elevation],
    appearance.emphasis === undefined
      ? undefined
      : businessAppearanceRecipes.emphasis[appearance.emphasis],
  ].filter((className): className is string => className !== undefined);

  return {
    root: rootClasses.join(" "),
    image:
      appearance.imageTreatment === undefined
        ? ""
        : businessAppearanceRecipes.imageTreatment[
            appearance.imageTreatment
          ],
    detail:
      appearance.detailPresentation === undefined
        ? ""
        : businessAppearanceRecipes.detailPresentation[
            appearance.detailPresentation
          ],
    mobile:
      appearance.mobilePresentation === undefined
        ? ""
        : businessAppearanceRecipes.mobilePresentation[
            appearance.mobilePresentation
          ],
  };
}
