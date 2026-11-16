import type { ReactNode } from "react";
import type {
  BusinessAppearance,
  BusinessComponentProps,
  BusinessRecord,
  DeepReadonly,
} from "../../contracts";
import { BusinessCollection, BusinessSurface } from "../../shared";
import {
  coreDataStates,
  coreRecipes,
  defineCoreDescriptor,
  resolveCoreAppearanceClassName,
} from "../shared";

export type RepeaterViewSlot = "root" | "collection" | "item" | "detail";
export type RepeaterViewAppearance = BusinessAppearance<
  "list" | "cards" | "split",
  RepeaterViewSlot
>;
export interface RepeaterViewProps<
  TRecord extends BusinessRecord = BusinessRecord,
> extends BusinessComponentProps<TRecord> {
  readonly renderItem: (
    record: DeepReadonly<TRecord>,
    index: number,
  ) => ReactNode;
  readonly detail?: ReactNode;
  readonly appearance?: RepeaterViewAppearance;
}

export function RepeaterView<TRecord extends BusinessRecord = BusinessRecord>({
  records,
  state,
  labels,
  renderItem,
  detail,
  appearance,
}: RepeaterViewProps<TRecord>) {
  const variant = appearance?.variant ?? "list";
  const collectionClassName =
    variant === "cards"
      ? coreRecipes.grid
      : variant === "split"
        ? coreRecipes.split
        : coreRecipes.stack;
  return (
    <BusinessSurface
      state={state}
      title={labels.title ?? labels.collection ?? "Items"}
      description={labels.description}
      appearance={{
        variant: "panel",
        classNames: { root: resolveCoreAppearanceClassName(appearance) },
      }}
    >
      <div data-view="RepeaterView" data-layout={variant}>
        <BusinessCollection
          state={{ status: "ready" }}
          records={records}
          labels={labels}
          renderItem={renderItem}
          detail={detail}
          appearance={{
            variant: appearance?.variant,
            classNames: {
              root:
                appearance?.classNames?.collection ?? collectionClassName,
              item: appearance?.classNames?.item ?? "",
              detail: appearance?.classNames?.detail ?? "",
            },
          }}
        />
      </div>
    </BusinessSurface>
  );
}

export const repeaterViewDescriptor = defineCoreDescriptor({
  name: "RepeaterView",
  category: "core",
  description: "Record-bound repetition shell for host-composed item templates.",
  capabilities: ["record-repeat", "item-composition", "optional-detail"],
  industryTags: ["cross-industry"],
  useWhen: ["Each record needs a custom, reusable item template."],
  avoidWhen: ["Dense field comparison or workflow lanes define the task."],
  variants: ["list", "cards", "split"],
  baseComponents: ["Item", "Card"],
  sharedComponents: ["BusinessCollection", "BusinessSurface"],
  actions: [],
  states: coreDataStates,
  responsive: ["split detail collapses below collection"],
  copyRoot: "core/RepeaterView",
  example: "examples/core/RepeaterView.tsx",
});
