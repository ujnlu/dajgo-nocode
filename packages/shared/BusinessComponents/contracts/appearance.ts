export type BusinessClassNames<TSlot extends string> = [TSlot] extends [never]
  ? never
  : Readonly<Partial<Record<TSlot, string>>>;

export function defineBusinessClassNames<TSlot extends string>() {
  return <
    const TClassNames extends Readonly<Record<string, string>>,
  >(
    classNames: TClassNames &
      Readonly<Partial<Record<TSlot, string>>> &
      Record<Exclude<keyof TClassNames, TSlot>, never>,
  ): TClassNames => classNames;
}

export interface BusinessAppearance<
  TVariant extends string = string,
  TSlot extends string = never,
> {
  readonly variant?: TVariant;
  /* How much of its band the surface takes. The band's own width is the page's to set;
     this is the measure of the content inside it, which nothing else could express. */
  readonly width?: "full" | "wide" | "standard" | "narrow";
  readonly density?: "compact" | "comfortable" | "spacious";
  readonly surface?: "flat" | "outlined" | "elevated";
  /* Whether the surface brings its own container. BusinessSurface has understood
     "card" | "flat" | "unstyled" since it was written, and 161 components inherit it,
     but the value was only reachable through a `shell` prop nothing passes and the
     contract never published -- so every one of them was a Card unless `surface` was
     "flat", and "unstyled" could not be selected at all. Chosen here it is a decision;
     left out it stays the Card it has always been. */
  readonly shell?: "card" | "flat" | "unstyled";
  readonly radius?: "none" | "small" | "medium" | "large";
  readonly elevation?: "none" | "subtle" | "overlay";
  readonly emphasis?: "content" | "status" | "action" | "media";
  readonly imageTreatment?: "none" | "cover" | "contain" | "background";
  readonly detailPresentation?: "inline" | "sheet" | "dialog" | "page";
  /* How a surface prints the columns its View declared. `list` is the record-table
     reading -- one label/value row per column -- and is what a card does when nothing
     asks otherwise. `inline` compacts them onto one line. `none` means the surface
     composes those facts itself: browser QA still requires every declared field to be
     visible and bound to a value, so `none` moves the fields, it does not drop them. */
  readonly factsPresentation?: "list" | "inline" | "none";
  readonly mobilePresentation?: "stack" | "cards" | "drill-in";
  readonly classNames?: BusinessClassNames<TSlot>;
}
