import { Badge } from "@/components/ui/badge";
import { Button } from "@/components/ui/button";
import { BusinessSurface } from "../../shared";
import { type AnalyticsGovernanceBaseProps, cloneJsonSnapshot, defineAnalyticsGovernanceDescriptor, hasCompleteAnalyticsAuthority, type JsonValue, resolveAnalyticsAppearanceClassName } from "../shared/analyticsModels";

export interface DataQualityIssue {
  readonly id: string; readonly recordId: string; readonly fieldId: string;
  readonly currentValue: JsonValue; readonly suggestedValue: JsonValue;
  readonly status: string; readonly expectedRevision: string;
}
export interface DataQualityViewActions {
  readonly applyCorrection: {
    readonly issueId: string; readonly recordId: string; readonly fieldId: string;
    readonly before: JsonValue; readonly after: JsonValue; readonly expectedStatus: string; readonly expectedRevision: string;
  };
}
export type DataQualityViewVariant = "issue-queue" | "quality-cards";
export interface DataQualityViewProps extends AnalyticsGovernanceBaseProps<DataQualityViewActions, DataQualityViewVariant> {
  readonly issues: readonly DataQualityIssue[];
}
export function DataQualityView({ issues, state, labels, permissions, actions, appearance }: DataQualityViewProps) {
  const safeIssues = cloneJsonSnapshot(issues);
  const canApply = hasCompleteAnalyticsAuthority(
    safeIssues.map(({ id }) => id),
    safeIssues.map(({ recordId }) => recordId),
    safeIssues.map(({ fieldId }) => fieldId),
    safeIssues.map(({ status }) => status),
    safeIssues.map(({ expectedRevision }) => expectedRevision),
  ) &&
    safeIssues.every((issue) => JSON.stringify(issue.currentValue) !== JSON.stringify(issue.suggestedValue)) &&
    permissions.actions?.applyCorrection === true && actions?.custom?.applyCorrection !== undefined;
  return <BusinessSurface state={state} title={labels.title ?? "Data quality"}>
    <section data-view="DataQualityView" className={resolveAnalyticsAppearanceClassName(appearance)}>
      <ul className="divide-y rounded-lg border">{safeIssues.map((issue) => <li key={issue.id} className="grid gap-2 p-3">
        <div className="flex justify-between"><strong>{issue.recordId} · {issue.fieldId}</strong><Badge variant="outline">{issue.status}</Badge></div>
        <p><del>{JSON.stringify(issue.currentValue)}</del> → <ins>{JSON.stringify(issue.suggestedValue)}</ins></p>
        {canApply ? <Button data-action="apply-correction" onClick={() => actions?.custom?.applyCorrection?.({
          issueId: issue.id, recordId: issue.recordId, fieldId: issue.fieldId,
          before: cloneJsonSnapshot(issue.currentValue), after: cloneJsonSnapshot(issue.suggestedValue),
          expectedStatus: issue.status, expectedRevision: issue.expectedRevision,
        })}>Apply correction</Button> : null}
      </li>)}</ul>
    </section>
  </BusinessSurface>;
}
export const dataQualityViewDescriptor = defineAnalyticsGovernanceDescriptor({
  name: "DataQualityView", description: "Reviews explicit current and suggested values for host-identified quality issues.",
  capabilities: ["data-quality", "explicit-correction", "expected-revision"], actions: ["applyCorrection"],
  variants: ["issue-queue", "quality-cards"], baseComponents: ["Badge", "Button"],
  useWhen: "A quality service supplies concrete corrections.", avoidWhen: "The client would determine data correctness.",
});
