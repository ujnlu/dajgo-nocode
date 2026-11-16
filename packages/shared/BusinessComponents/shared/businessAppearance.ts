import type { BusinessAppearance } from "../contracts";

export type SharedBusinessAppearance<
  TVariant extends string,
  TSlot extends string,
> = BusinessAppearance<TVariant, TSlot>;

export function businessSlotClassName<TSlot extends string>(
  appearance:
    | BusinessAppearance<string, TSlot>
    | undefined,
  slot: TSlot,
  baseClassName?: string,
) {
  return [baseClassName, appearance?.classNames?.[slot]]
    .filter(Boolean)
    .join(" ");
}
