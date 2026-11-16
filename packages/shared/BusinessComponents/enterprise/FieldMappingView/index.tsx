import { Button } from "@/components/ui/button";
import { BusinessSurface } from "../../shared";
import { type AnalyticsGovernanceBaseProps, defineAnalyticsGovernanceDescriptor, hasCompleteAnalyticsAuthority, resolveAnalyticsAppearanceClassName } from "../shared/analyticsModels";

export interface DeclaredFieldMapping {
  readonly id: string; readonly sourceField: string; readonly currentTargetField: string;
  readonly proposedTargetField: string; readonly expectedRevision: string;
}
export interface FieldMappingViewActions {
  readonly saveMapping: {
    readonly mappingId: string; readonly sourceField: string;
    readonly beforeTargetField: string; readonly afterTargetField: string; readonly expectedRevision: string;
  };
}
export type FieldMappingViewVariant = "mapping-table" | "mapping-flow";
export interface FieldMappingViewProps extends AnalyticsGovernanceBaseProps<FieldMappingViewActions, FieldMappingViewVariant> {
  readonly mappings: readonly DeclaredFieldMapping[];
}
export function FieldMappingView({ mappings, state, labels, permissions, actions, appearance }: FieldMappingViewProps) {
  const canSave = hasCompleteAnalyticsAuthority(
    mappings.map(({ id }) => id),
    mappings.map(({ sourceField }) => sourceField),
    mappings.map(({ expectedRevision }) => expectedRevision),
  ) &&
    mappings.every(({ currentTargetField, proposedTargetField }) => currentTargetField !== proposedTargetField) &&
    permissions.actions?.saveMapping === true && actions?.custom?.saveMapping !== undefined;
  return <BusinessSurface state={state} title={labels.title ?? "Field mapping"}>
    <section data-view="FieldMappingView" className={resolveAnalyticsAppearanceClassName(appearance)}>
      <ul className="space-y-3">{mappings.map((mapping) => <li key={mapping.id} className="grid grid-cols-[1fr_auto_1fr_auto] items-center gap-3 rounded-lg border p-3">
        <code>{mapping.sourceField}</code><span>maps to</span>
        <div><del>{mapping.currentTargetField}</del><br /><ins>{mapping.proposedTargetField}</ins></div>
        {canSave ? <Button data-action="save-mapping" onClick={() => actions?.custom?.saveMapping?.({
          mappingId: mapping.id, sourceField: mapping.sourceField, beforeTargetField: mapping.currentTargetField,
          afterTargetField: mapping.proposedTargetField, expectedRevision: mapping.expectedRevision,
        })}>Save mapping</Button> : null}
      </li>)}</ul>
    </section>
  </BusinessSurface>;
}
export const fieldMappingViewDescriptor = defineAnalyticsGovernanceDescriptor({
  name: "FieldMappingView", description: "Shows explicit source-to-target mapping changes with expected revision.",
  capabilities: ["field-mapping", "before-after", "expected-revision"], actions: ["saveMapping"],
  variants: ["mapping-table", "mapping-flow"], baseComponents: ["Button"],
  useWhen: "Mapping changes are proposed explicitly by a host.", avoidWhen: "Target fields would be guessed from labels.",
});
