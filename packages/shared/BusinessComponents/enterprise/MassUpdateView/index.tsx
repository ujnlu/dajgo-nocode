import { Button } from "@/components/ui/button";
import { BusinessSurface } from "../../shared";
import {
  type AnalyticsGovernanceBaseProps,
  compileExplicitFieldChanges,
  defineAnalyticsGovernanceDescriptor,
  type ExplicitFieldChange,
  hasCompleteAnalyticsAuthority,
  resolveAnalyticsAppearanceClassName,
} from "../shared/analyticsModels";

export interface MassUpdateSelection {
  readonly recordId: string;
  readonly expectedRevision: string;
}
export interface MassUpdateViewActions {
  readonly applyChanges: {
    readonly recordIds: readonly string[];
    readonly expectedRevisions: Readonly<Record<string, string>>;
    readonly changes: readonly ExplicitFieldChange[];
  };
}
export type MassUpdateViewVariant = "operation-sheet" | "change-list";
export interface MassUpdateViewProps
  extends AnalyticsGovernanceBaseProps<
    MassUpdateViewActions,
    MassUpdateViewVariant
  > {
  readonly selection: readonly MassUpdateSelection[];
  readonly changes: readonly ExplicitFieldChange[];
}

export function MassUpdateView({
  selection,
  changes,
  state,
  labels,
  permissions,
  actions,
  appearance,
}: MassUpdateViewProps) {
  const explicitChanges = compileExplicitFieldChanges(changes);
  const canApply =
    hasCompleteAnalyticsAuthority(
      selection.map(({ recordId }) => recordId),
      selection.map(({ expectedRevision }) => expectedRevision),
      explicitChanges,
    ) &&
    permissions.actions?.applyChanges === true &&
    actions?.custom?.applyChanges !== undefined;
  return (
    <BusinessSurface state={state} title={labels.title ?? "Mass update"}>
      <section
        data-view="MassUpdateView"
        className={resolveAnalyticsAppearanceClassName(
          appearance,
          "grid gap-4 border-l-4 border-primary",
        )}
      >
        <header>
          <strong>{selection.length} records queued</strong>
          <p>{explicitChanges.length} declared field changes</p>
        </header>
        {canApply ? (
          <Button
            data-action="apply-changes"
            onClick={() =>
              actions?.custom?.applyChanges?.({
                recordIds: selection.map(({ recordId }) => recordId),
                expectedRevisions: Object.fromEntries(
                  selection.map(({ recordId, expectedRevision }) => [
                    recordId,
                    expectedRevision,
                  ]),
                ),
                changes: explicitChanges,
              })
            }
          >
            {labels.submit ?? "Run mass update"}
          </Button>
        ) : null}
      </section>
    </BusinessSurface>
  );
}

export const massUpdateViewDescriptor = defineAnalyticsGovernanceDescriptor({
  name: "MassUpdateView",
  description: "Queues a declared multi-record update with optimistic revisions.",
  capabilities: ["mass-update", "expected-revisions", "declared-changes"],
  actions: ["applyChanges"],
  variants: ["operation-sheet", "change-list"],
  baseComponents: ["Button"],
  useWhen: "Operators need to apply one supplied change set to many records.",
  avoidWhen: "Expected revisions are unavailable.",
});
