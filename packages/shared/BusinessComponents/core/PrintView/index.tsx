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
  name: "PrintView",
  role: "print-preview",
  itemRole: "print-section",
  capability: "print-preparation",
  useWhen: "Content needs a bounded print reading order.",
  avoidWhen: "The document is still being assembled.",
  variants: ["default", "compact", "focused"],
  emptyLabel: "Print preview",
} as const;
export type PrintViewAppearance = BatchBAppearance;
export interface PrintViewActions {
  readonly requestPrint: { readonly sectionId: string };
}
export interface PrintViewProps extends BatchBContentProps {
  readonly appearance?: PrintViewAppearance;
  readonly permissions: BusinessPermissions<PrintViewActions>;
  readonly actions?: BatchBActions<PrintViewActions>;
}
export function PrintView({
  records = [],
  fields,
  state,
  labels,
  appearance,
  summary,
  permissions,
  actions,
}: PrintViewProps) {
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
          permissions.actions?.requestPrint &&
          actions?.custom?.requestPrint ? (
            <Button
              type="button"
              data-action="request-print"
              onClick={() =>
                actions.custom?.requestPrint?.({ sectionId: record.id })
              }
            >
              {labels.action ?? "Print"}
            </Button>
          ) : null
        }
      >
        <section data-content="print-section"><p>{String(value)}</p></section>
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
export const printViewDescriptor =
  defineBatchBDescriptor(recipe, ["requestPrint"]);
