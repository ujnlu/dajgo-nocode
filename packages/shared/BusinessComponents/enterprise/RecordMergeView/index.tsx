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

export interface RecordMergePlan {
  readonly id: string;
  readonly sourceRecordId: string;
  readonly targetRecordId: string;
  readonly expectedSourceRevision: string;
  readonly expectedTargetRevision: string;
  readonly changes: readonly ExplicitFieldChange[];
}
export interface RecordMergeViewActions {
  readonly mergeRecords: {
    readonly planId: string;
    readonly sourceRecordId: string;
    readonly targetRecordId: string;
    readonly expectedSourceRevision: string;
    readonly expectedTargetRevision: string;
    readonly changes: readonly ExplicitFieldChange[];
  };
}
export type RecordMergeViewVariant = "merge-plan" | "source-target";
export interface RecordMergeViewProps
  extends AnalyticsGovernanceBaseProps<RecordMergeViewActions, RecordMergeViewVariant> {
  readonly plans: readonly RecordMergePlan[];
}

export function RecordMergeView({
  plans, state, labels, permissions, actions, appearance,
}: RecordMergeViewProps) {
  const canMerge = hasCompleteAnalyticsAuthority(
    plans.map(({ id }) => id),
    plans.map(({ sourceRecordId }) => sourceRecordId),
    plans.map(({ targetRecordId }) => targetRecordId),
    plans.map(({ expectedSourceRevision }) => expectedSourceRevision),
    plans.map(({ expectedTargetRevision }) => expectedTargetRevision),
    plans.map(({ changes }) => changes),
  ) &&
    plans.every(({ sourceRecordId, targetRecordId }) => sourceRecordId !== targetRecordId) &&
    permissions.actions?.mergeRecords === true &&
    actions?.custom?.mergeRecords !== undefined;
  return (
    <BusinessSurface state={state} title={labels.title ?? "Record merge"}>
      <section data-view="RecordMergeView" className={resolveAnalyticsAppearanceClassName(appearance)}>
        {plans.map((plan) => {
          const changes = compileExplicitFieldChanges(plan.changes);
          return <Card key={plan.id}><CardContent className="grid gap-3">
            <div className="grid grid-cols-[1fr_auto_1fr] items-center gap-2">
              <code>{plan.sourceRecordId}</code><span aria-hidden>→</span><code>{plan.targetRecordId}</code>
            </div>
            <p>{changes.length} declared changes</p>
            {canMerge ? <Button data-action="merge-records" onClick={() =>
              actions?.custom?.mergeRecords?.({
                planId: plan.id, sourceRecordId: plan.sourceRecordId,
                targetRecordId: plan.targetRecordId,
                expectedSourceRevision: plan.expectedSourceRevision,
                expectedTargetRevision: plan.expectedTargetRevision, changes,
              })
            }>{labels.submit ?? "Merge records"}</Button> : null}
          </CardContent></Card>;
        })}
      </section>
    </BusinessSurface>
  );
}

export const recordMergeViewDescriptor = defineAnalyticsGovernanceDescriptor({
  name: "RecordMergeView",
  description: "Reviews source-to-target merge plans with both expected revisions.",
  capabilities: ["record-merge", "source-target-identity", "explicit-changes"],
  actions: ["mergeRecords"],
  variants: ["merge-plan", "source-target"],
  baseComponents: ["Card", "Button"],
  useWhen: "An authoritative service supplies a complete merge plan.",
  avoidWhen: "The client would select winners or reconcile fields.",
});
