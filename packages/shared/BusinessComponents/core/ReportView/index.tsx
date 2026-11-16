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
  name: "ReportView",
  role: "business-report",
  itemRole: "report-section",
  capability: "evidence-reporting",
  useWhen: "Findings, measures, and narrative need one review artifact.",
  avoidWhen: "Users need live operational editing.",
  variants: ["default", "compact", "focused"],
  emptyLabel: "Report",
} as const;
export type ReportViewAppearance = BatchBAppearance;
export interface ReportViewActions {
  readonly exportReport: { readonly reportId: string };
}
export interface ReportViewProps extends BatchBContentProps {
  readonly appearance?: ReportViewAppearance;
  readonly permissions: BusinessPermissions<ReportViewActions>;
  readonly actions?: BatchBActions<ReportViewActions>;
}
export function ReportView({
  records = [],
  fields,
  state,
  labels,
  appearance,
  summary,
  permissions,
  actions,
}: ReportViewProps) {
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
          permissions.actions?.exportReport &&
          actions?.custom?.exportReport ? (
            <Button
              type="button"
              data-action="export-report"
              onClick={() =>
                actions.custom?.exportReport?.({ reportId: record.id })
              }
            >
              {labels.action ?? "Export report"}
            </Button>
          ) : null
        }
      >
        <section data-content="report-section"><p>{String(value)}</p></section>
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
export const reportViewDescriptor =
  defineBatchBDescriptor(recipe, ["exportReport"]);
