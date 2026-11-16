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
  name: "InventoryView",
  role: "stock-operations",
  itemRole: "stock-item",
  capability: "stock-adjustment",
  useWhen: "Current stock and replenishment status drive action.",
  avoidWhen: "Only products for purchase are being presented.",
  variants: ["default", "compact", "focused"],
  emptyLabel: "Inventory",
} as const;
export type InventoryViewAppearance = BatchBAppearance;
export interface InventoryViewActions {
  readonly adjustStock: { readonly itemId: string; readonly delta: number };
}
export interface InventoryViewProps extends BatchBContentProps {
  readonly appearance?: InventoryViewAppearance;
  readonly permissions?: BusinessPermissions<InventoryViewActions>;
  readonly actions?: BatchBActions<InventoryViewActions>;
}
const denied = { canCreate: false, canUpdate: false, canDelete: false } as const;
export function InventoryView({
  records = [],
  fields,
  state,
  labels,
  appearance,
  summary,
  permissions = denied,
  actions,
}: InventoryViewProps) {
  const [drafts, setDrafts] = useState<Readonly<Record<string, string>>>({});
  const items = records.map((record) => {
    const stock = batchBValue(record, fields);
    const draft = drafts[record.id] ?? "0";
    const delta = Number(draft);
    const isValid =
      draft.trim() !== "" && Number.isFinite(delta) && Number.isInteger(delta);
    return (
      <BatchBCard
        key={record.id}
        record={record}
        fields={fields}
        itemRole={recipe.itemRole}
        appearance={appearance}
        actions={
          permissions.actions?.adjustStock &&
          actions?.custom?.adjustStock ? (
            <Button
              type="button"
              data-action="adjust-stock"
              disabled={!isValid}
              onClick={() => {
                if (isValid) {
                  actions.custom?.adjustStock?.({ itemId: record.id, delta });
                }
              }}
            >
              {labels.adjust ?? "Adjust stock"}
            </Button>
          ) : null
        }
      >
        <output>{`${labels.stock ?? "Stock"} ${String(stock)}`}</output>
        <Input
          type="number"
          step={1}
          value={draft}
          data-adjustment-for={record.id}
          aria-label={`${labels.adjust ?? "Adjustment"} ${record.id}`}
          onChange={(event) =>
            setDrafts((current) => ({
              ...current,
              [record.id]: event.currentTarget.value,
            }))
          }
        />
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
export const inventoryViewDescriptor = defineBatchBDescriptor(recipe, [
  "adjustStock",
]);
