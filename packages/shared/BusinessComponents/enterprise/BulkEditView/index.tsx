import { Button } from "@/components/ui/button";
import { Card, CardContent } from "@/components/ui/card";
import { BusinessSurface } from "../../shared";
import {
  type AnalyticsGovernanceBaseProps,
  compileExplicitFieldChanges,
  defineAnalyticsGovernanceDescriptor,
  type ExplicitFieldChange,
  hasCompleteAnalyticsAuthority,
  resolveAnalyticsAppearanceClassName,
} from "../shared/analyticsModels";

export interface BulkEditSelection {
  readonly recordId: string;
  readonly expectedRevision: string;
}
export interface BulkEditViewActions {
  readonly applyChanges: {
    readonly recordIds: readonly string[];
    readonly expectedRevisions: Readonly<Record<string, string>>;
    readonly changes: readonly ExplicitFieldChange[];
  };
}
export type BulkEditViewVariant = "review-panel" | "compact-summary";
export interface BulkEditViewProps
  extends AnalyticsGovernanceBaseProps<
    BulkEditViewActions,
    BulkEditViewVariant
  > {
  readonly selection: readonly BulkEditSelection[];
  readonly changes: readonly ExplicitFieldChange[];
}

export function BulkEditView({
  selection,
  changes,
  state,
  labels,
  permissions,
  actions,
  appearance,
}: BulkEditViewProps) {
  const explicitChanges = compileExplicitFieldChanges(changes);
  const canApply =
    hasCompleteAnalyticsAuthority(
      selection.map(({ recordId }) => recordId),
      selection.map(({ expectedRevision }) => expectedRevision),
      explicitChanges,
    ) &&
    permissions.actions?.applyChanges === true &&
    actions?.custom?.applyChanges !== undefined;
  const submit = () =>
    actions?.custom?.applyChanges?.({
      recordIds: selection.map(({ recordId }) => recordId),
      expectedRevisions: Object.fromEntries(
        selection.map(({ recordId, expectedRevision }) => [
          recordId,
          expectedRevision,
        ]),
      ),
      changes: explicitChanges,
    });
  return (
    <BusinessSurface state={state} title={labels.title ?? "Bulk edit"}>
      <section
        data-view="BulkEditView"
        className={resolveAnalyticsAppearanceClassName(appearance)}
      >
        <Card>
          <CardContent className="grid gap-3">
            <p>{selection.length} selected records</p>
            <ul>
              {explicitChanges.map((change) => (
                <li key={change.fieldId}>{change.fieldId}</li>
              ))}
            </ul>
            {canApply ? (
              <Button data-action="apply-changes" onClick={submit}>
                {labels.submit ?? "Apply changes"}
              </Button>
            ) : null}
          </CardContent>
        </Card>
      </section>
    </BusinessSurface>
  );
}

export const bulkEditViewDescriptor = defineAnalyticsGovernanceDescriptor({
  name: "BulkEditView",
  description: "Reviews explicit before-and-after changes across selected records.",
  capabilities: ["bulk-edit", "expected-revisions", "change-review"],
  actions: ["applyChanges"],
  variants: ["review-panel", "compact-summary"],
  baseComponents: ["Card", "Button"],
  useWhen: "A host has supplied record revisions and explicit field changes.",
  avoidWhen: "The client would need to infer changes or current revisions.",
});
