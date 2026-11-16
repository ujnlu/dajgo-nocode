import { useState } from "react";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import type { BusinessPermissions } from "../../contracts";
import type {
  BatchBActions,
  BatchBAppearance,
  BatchBContentProps,
} from "../shared/batchB";
import {
  BatchBCard,
  BatchBFrame,
  batchBValue,
  defineBatchBDescriptor,
} from "../shared/batchB";

const recipe = {
  name: "CartView",
  role: "purchase-cart",
  itemRole: "cart-line",
  capability: "cart-review",
  useWhen: "Selected items and quantities must be reviewed before checkout.",
  avoidWhen: "Products are only being discovered.",
  variants: ["default", "compact", "focused"],
  emptyLabel: "Cart",
} as const;
export type CartViewAppearance = BatchBAppearance;
export interface CartViewActions {
  readonly updateQuantity: {
    readonly lineId: string;
    readonly quantity: number;
  };
  readonly removeLine: { readonly lineId: string };
}
export interface CartViewProps extends BatchBContentProps {
  readonly appearance?: CartViewAppearance;
  readonly permissions: BusinessPermissions<CartViewActions>;
  readonly actions?: BatchBActions<CartViewActions>;
}
function initialQuantity(value: unknown): string {
  return typeof value === "number" && Number.isInteger(value) && value >= 0
    ? String(value)
    : "0";
}
export function CartView({
  records = [],
  fields,
  state,
  labels,
  appearance,
  summary,
  permissions,
  actions,
}: CartViewProps) {
  const [drafts, setDrafts] = useState<Readonly<Record<string, string>>>({});
  const items = records.map((record) => {
    const value = batchBValue(record, fields);
    const draft = drafts[record.id] ?? initialQuantity(value);
    const quantity = Number(draft);
    const isValid =
      draft.trim() !== "" &&
      Number.isFinite(quantity) &&
      Number.isInteger(quantity) &&
      quantity >= 0;
    return (
      <BatchBCard
        key={record.id}
        record={record}
        fields={fields}
        itemRole={recipe.itemRole}
        appearance={appearance}
        actions={
          <>
            {permissions.actions?.updateQuantity &&
            actions?.custom?.updateQuantity ? (
              <Button
                type="button"
                variant="outline"
                data-action="update-quantity"
                disabled={!isValid}
                onClick={() => {
                  if (isValid) {
                    actions.custom?.updateQuantity?.({
                      lineId: record.id,
                      quantity,
                    });
                  }
                }}
              >
                {labels.update ?? "Update quantity"}
              </Button>
            ) : null}
            {permissions.actions?.removeLine &&
            actions?.custom?.removeLine ? (
              <Button
                type="button"
                variant="ghost"
                data-action="remove-line"
                onClick={() =>
                  actions.custom?.removeLine?.({ lineId: record.id })
                }
              >
                {labels.remove ?? "Remove"}
              </Button>
            ) : null}
          </>
        }
      >
        <label>
          {labels.quantity ?? "Quantity"}
          <Input
            type="number"
            min={0}
            step={1}
            value={draft}
            data-quantity-for={record.id}
            aria-invalid={!isValid}
            onChange={(event) =>
              setDrafts((current) => ({
                ...current,
                [record.id]: event.currentTarget.value,
              }))
            }
          />
        </label>
      </BatchBCard>
    );
  });
  return (
    <BatchBFrame
      recipe={recipe}
      state={state}
      labels={labels}
      appearance={appearance}
      summary={summary}
      items={items}
    />
  );
}
export const cartViewDescriptor = defineBatchBDescriptor(recipe, [
  "updateQuantity",
  "removeLine",
]);
