import type { ReactNode } from "react";
import {
  Item,
  ItemContent,
  ItemGroup,
} from "@/components/ui/item";
import {
  type BusinessDataState,
  type BusinessLabels,
  type BusinessRecord,
  type DeepReadonly,
  defineBusinessClassNames,
} from "../contracts";
import { BusinessDataState as DataState } from "./BusinessDataState";
import {
  businessSlotClassName,
  type SharedBusinessAppearance,
} from "./businessAppearance";

export type BusinessCollectionSlot =
  | "root"
  | "content"
  | "item"
  | "detail"
  | "collection"
  | "list";
export type BusinessCollectionVariant = "list" | "cards" | "split";

export const defineBusinessCollectionClassNames =
  defineBusinessClassNames<BusinessCollectionSlot>();

export interface BusinessCollectionProps<
  TRecord extends BusinessRecord = BusinessRecord,
> {
  readonly state: BusinessDataState;
  readonly records: readonly DeepReadonly<TRecord>[];
  readonly labels: BusinessLabels;
  readonly detail?: ReactNode;
  readonly renderItem: (
    record: DeepReadonly<TRecord>,
    index: number,
  ) => ReactNode;
  readonly appearance?: SharedBusinessAppearance<
    BusinessCollectionVariant,
    BusinessCollectionSlot
  >;
}

export function BusinessCollection<
  TRecord extends BusinessRecord = BusinessRecord,
>({
  state,
  records,
  labels,
  detail,
  renderItem,
  appearance,
}: BusinessCollectionProps<TRecord>) {
  if (state.status !== "ready") {
    return <DataState state={state} />;
  }

  return (
    <DataState state={state}>
      <section
        aria-label={labels.collection ?? "Collection"}
        data-business-component="collection"
        data-variant={appearance?.variant ?? "list"}
        className={businessSlotClassName(
          appearance,
          "root",
          businessSlotClassName(appearance, "collection"),
        )}
      >
        <ItemGroup
          className={businessSlotClassName(
            appearance,
            "content",
            businessSlotClassName(appearance, "list"),
          )}
        >
          {records.map((record, index) => {
            const item = renderItem(record, index);
            if (
              item === null ||
              item === undefined ||
              typeof item === "boolean"
            ) {
              return null;
            }

            return (
              <Item
                role="listitem"
                key={record.id}
                data-record-id={record.id}
                className={businessSlotClassName(appearance, "item")}
              >
                <ItemContent>{item}</ItemContent>
              </Item>
            );
          })}
        </ItemGroup>
        {detail ? (
          <aside className={businessSlotClassName(appearance, "detail")}>
            {detail}
          </aside>
        ) : null}
      </section>
    </DataState>
  );
}
