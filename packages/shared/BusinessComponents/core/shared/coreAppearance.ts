import type { BusinessAppearance } from "../../contracts";
import { resolveBusinessAppearanceRecipe } from "../../styles/recipes";

export function resolveCoreAppearanceClassName<
  TVariant extends string,
  TSlot extends string,
>(
  appearance: BusinessAppearance<TVariant, TSlot> | undefined,
  structuralClassName?: string,
): string {
  const recipe = resolveBusinessAppearanceRecipe(appearance ?? {});
  return [
    structuralClassName,
    recipe.root,
    recipe.image,
    recipe.detail,
    recipe.mobile,
    appearance?.classNames?.["root" as TSlot],
  ]
    .filter(Boolean)
    .join(" ");
}
