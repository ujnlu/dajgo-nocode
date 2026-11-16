import { Button } from "@/components/ui/button";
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
  name: "InvoiceView",
  role: "invoice-ledger",
  itemRole: "invoice-line",
  capability: "billing-review",
  useWhen: "Charges, totals, and payment status need formal review.",
  avoidWhen: "Items are still being selected for purchase.",
  variants: ["default", "compact", "focused"],
  emptyLabel: "Invoice",
} as const;
export type InvoiceViewAppearance = BatchBAppearance;
export interface InvoiceViewActions {
  readonly invoiceAction: {
    readonly invoiceId: string;
    readonly intent: "send" | "mark-paid";
  };
}
export interface InvoiceViewProps extends BatchBContentProps {
  readonly appearance?: InvoiceViewAppearance;
  readonly permissions: BusinessPermissions<InvoiceViewActions>;
  readonly actions?: BatchBActions<InvoiceViewActions>;
}
export function InvoiceView({
  records = [],
  fields,
  state,
  labels,
  appearance,
  summary,
  permissions,
  actions,
}: InvoiceViewProps) {
  const items = records.map((record) => {
    const amount = batchBValue(record, fields);
    return (
      <BatchBCard
        key={record.id}
        record={record}
        fields={fields}
        itemRole={recipe.itemRole}
        appearance={appearance}
        actions={
          permissions.actions?.invoiceAction &&
          actions?.custom?.invoiceAction ? (
            (["send", "mark-paid"] as const).map((intent) => (
              <Button
                key={intent}
                type="button"
                variant={intent === "send" ? "outline" : "default"}
                data-action={`invoice-${intent}`}
                onClick={() =>
                  actions.custom?.invoiceAction?.({
                    invoiceId: record.id,
                    intent,
                  })
                }
              >
                {labels[intent] ?? intent}
              </Button>
            ))
          ) : null
        }
      >
        <dl data-content="invoice-line">
          <dt>{labels.amount ?? "Amount"}</dt>
          <dd>
            <output>{String(amount)}</output>
          </dd>
        </dl>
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
export const invoiceViewDescriptor = defineBatchBDescriptor(recipe, [
  "invoiceAction",
]);
