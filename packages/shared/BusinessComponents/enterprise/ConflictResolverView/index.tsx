import { Button } from "@/components/ui/button";
import { Card, CardContent } from "@/components/ui/card";
import { BusinessSurface } from "../../shared";
import { type AnalyticsGovernanceBaseProps, cloneJsonSnapshot, defineAnalyticsGovernanceDescriptor, hasCompleteAnalyticsAuthority, type JsonValue, resolveAnalyticsAppearanceClassName } from "../shared/analyticsModels";

export interface DeclaredConflict {
  readonly id: string; readonly recordId: string; readonly fieldId: string;
  readonly baseValue: JsonValue; readonly localValue: JsonValue; readonly remoteValue: JsonValue;
  readonly selectedValue: JsonValue; readonly expectedRevision: string;
}
export interface ConflictResolverViewActions {
  readonly resolveConflict: {
    readonly conflictId: string; readonly recordId: string; readonly fieldId: string;
    readonly baseValue: JsonValue; readonly localValue: JsonValue; readonly remoteValue: JsonValue;
    readonly selectedValue: JsonValue; readonly expectedRevision: string;
  };
}
export type ConflictResolverViewVariant = "three-way" | "conflict-cards";
export interface ConflictResolverViewProps extends AnalyticsGovernanceBaseProps<ConflictResolverViewActions, ConflictResolverViewVariant> {
  readonly conflicts: readonly DeclaredConflict[];
}
export function ConflictResolverView({ conflicts, state, labels, permissions, actions, appearance }: ConflictResolverViewProps) {
  const safeConflicts = cloneJsonSnapshot(conflicts);
  const canResolve = hasCompleteAnalyticsAuthority(
    safeConflicts.map(({ id }) => id),
    safeConflicts.map(({ recordId }) => recordId),
    safeConflicts.map(({ fieldId }) => fieldId),
    safeConflicts.map(({ expectedRevision }) => expectedRevision),
  ) && permissions.actions?.resolveConflict === true && actions?.custom?.resolveConflict !== undefined;
  return <BusinessSurface state={state} title={labels.title ?? "Conflict resolver"}>
    <section data-view="ConflictResolverView" className={resolveAnalyticsAppearanceClassName(appearance)}>
      {safeConflicts.map((conflict) => <Card key={conflict.id}><CardContent className="grid gap-3">
        <strong>{conflict.recordId} · {conflict.fieldId}</strong>
        <dl className="grid grid-cols-3 gap-2"><div><dt>Base</dt><dd>{JSON.stringify(conflict.baseValue)}</dd></div>
          <div><dt>Local</dt><dd>{JSON.stringify(conflict.localValue)}</dd></div>
          <div><dt>Remote</dt><dd>{JSON.stringify(conflict.remoteValue)}</dd></div></dl>
        <p>Selected: {JSON.stringify(conflict.selectedValue)}</p>
        {canResolve ? <Button data-action="resolve-conflict" onClick={() =>
          actions?.custom?.resolveConflict?.(cloneJsonSnapshot({
            conflictId: conflict.id, recordId: conflict.recordId, fieldId: conflict.fieldId,
            baseValue: conflict.baseValue, localValue: conflict.localValue, remoteValue: conflict.remoteValue,
            selectedValue: conflict.selectedValue, expectedRevision: conflict.expectedRevision,
          }))}>Resolve conflict</Button> : null}
      </CardContent></Card>)}
    </section>
  </BusinessSurface>;
}
export const conflictResolverViewDescriptor = defineAnalyticsGovernanceDescriptor({
  name: "ConflictResolverView", description: "Displays a supplied three-way conflict and emits the explicit selected value.",
  capabilities: ["conflict-resolution", "three-way-facts", "expected-revision"], actions: ["resolveConflict"],
  variants: ["three-way", "conflict-cards"], baseComponents: ["Card", "Button"],
  useWhen: "A persistence layer supplies base, local, remote, and selected facts.", avoidWhen: "The client would auto-resolve conflicts.",
});
