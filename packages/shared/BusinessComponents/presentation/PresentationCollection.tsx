import type { ReactNode } from "react";
import type {
  BusinessAppearance,
  BusinessDataState,
  BusinessLabels,
} from "../contracts";
import { BusinessSurface } from "../shared";
import { businessSlotClassName } from "../shared/businessAppearance";
import {
  presentationRecipes,
  resolvePresentationAppearanceClassNames,
} from "./presentation-recipes";

export type PresentationCollectionSlot =
  | "root"
  | "content"
  | "before"
  | "after";

export interface PresentationSlots {
  readonly before?: ReactNode;
  readonly after?: ReactNode;
}

export interface PresentationCollectionProps<
  TVariant extends string,
  TSlot extends string,
> {
  readonly name: string;
  readonly marker: string;
  readonly state: BusinessDataState;
  readonly labels: BusinessLabels;
  readonly appearance?: BusinessAppearance<
    TVariant,
    TSlot | PresentationCollectionSlot
  >;
  readonly slots?: PresentationSlots;
  readonly children?: ReactNode;
}

export function PresentationCollection<
  TVariant extends string,
  TSlot extends string,
>({
  name,
  marker,
  state,
  labels,
  appearance,
  slots,
  children,
}: PresentationCollectionProps<TVariant, TSlot>) {
  const resolvedAppearance =
    resolvePresentationAppearanceClassNames(appearance);

  return (
    <BusinessSurface
      state={state}
      title={labels.title ?? name}
      description={labels.description}
    >
      <section
        data-view={name}
        data-presentation={marker}
        data-variant={appearance?.variant}
        data-mobile-presentation={appearance?.mobilePresentation}
        className={businessSlotClassName(
          appearance,
          "root",
          [
            presentationRecipes.collection,
            resolvedAppearance.root,
            resolvedAppearance.detail,
          ]
            .filter(Boolean)
            .join(" "),
        )}
      >
        {slots?.before ? (
          <div className={businessSlotClassName(appearance, "before")}>
            {slots.before}
          </div>
        ) : null}
        <div
          className={businessSlotClassName(
            appearance,
            "content",
            resolvedAppearance.image,
          )}
        >
          {children}
        </div>
        {slots?.after ? (
          <div className={businessSlotClassName(appearance, "after")}>
            {slots.after}
          </div>
        ) : null}
      </section>
    </BusinessSurface>
  );
}
