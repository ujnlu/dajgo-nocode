import { Button } from "@/components/ui/button";
import type { BusinessPermissions, BusinessValue } from "../../contracts";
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
  name: "QRCodeView",
  role: "qr-handoff",
  itemRole: "handoff-target",
  capability: "device-handoff",
  useWhen: "A verified destination needs a scannable handoff.",
  avoidWhen: "The destination cannot be described accessibly.",
  variants: ["default", "compact", "focused"],
  emptyLabel: "QR handoff",
} as const;
export type QRCodeViewAppearance = BatchBAppearance;
export interface QRCodeViewActions {
  readonly requestHandoff: { readonly targetId: string; readonly targetValue: BusinessValue };
}
export interface QRCodeViewProps extends BatchBContentProps {
  readonly appearance?: QRCodeViewAppearance;
  readonly permissions: BusinessPermissions<QRCodeViewActions>;
  readonly actions?: BatchBActions<QRCodeViewActions>;
}
export function QRCodeView({
  records = [],
  fields,
  state,
  labels,
  appearance,
  summary,
  permissions,
  actions,
}: QRCodeViewProps) {
  const items = records.map((record) => {
    const value = batchBValue(record, fields);
    return (
      <BatchBCard
        key={record.id}
        record={record}
        fields={fields}
        itemRole={recipe.itemRole}
        appearance={appearance}
        actions={
          permissions.actions?.requestHandoff &&
          actions?.custom?.requestHandoff ? (
            <Button
              type="button"
              data-action="request-handoff"
              onClick={() =>
                actions.custom?.requestHandoff?.({ targetId: record.id, targetValue: value })
              }
            >
              {labels.action ?? "Open destination"}
            </Button>
          ) : null
        }
      >
        <figure data-content="qr-target"><div className="aspect-square border bg-muted" aria-hidden="true" /><figcaption>{String(value)}</figcaption></figure>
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
export const qrCodeViewDescriptor =
  defineBatchBDescriptor(recipe, ["requestHandoff"]);
