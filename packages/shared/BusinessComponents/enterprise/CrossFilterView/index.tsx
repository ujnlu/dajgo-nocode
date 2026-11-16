import { Button } from "@/components/ui/button";
import { BusinessSurface } from "../../shared";
import { type AnalyticsGovernanceBaseProps, cloneJsonSnapshot, defineAnalyticsGovernanceDescriptor, hasCompleteAnalyticsAuthority, type JsonValue, resolveAnalyticsAppearanceClassName } from "../shared/analyticsModels";

export interface CrossFilterDimension { readonly dimensionId: string; readonly selectedValues: readonly JsonValue[] }
export interface DeclaredCrossFilter {
  readonly id: string; readonly dimensions: readonly CrossFilterDimension[]; readonly expectedRevision: string;
}
export interface CrossFilterViewActions {
  readonly applyCrossFilter: {
    readonly filterId: string; readonly dimensions: readonly CrossFilterDimension[]; readonly expectedRevision: string;
  };
}
export type CrossFilterViewVariant = "dimension-chips" | "filter-matrix";
export interface CrossFilterViewProps extends AnalyticsGovernanceBaseProps<CrossFilterViewActions, CrossFilterViewVariant> {
  readonly filters: readonly DeclaredCrossFilter[];
}
export function CrossFilterView({ filters, state, labels, permissions, actions, appearance }: CrossFilterViewProps) {
  const safeFilters = cloneJsonSnapshot(filters);
  const canApply = hasCompleteAnalyticsAuthority(
    safeFilters.map(({ id }) => id),
    safeFilters.map(({ expectedRevision }) => expectedRevision),
    safeFilters.map(({ dimensions }) => dimensions),
  ) && permissions.actions?.applyCrossFilter === true && actions?.custom?.applyCrossFilter !== undefined;
  return <BusinessSurface state={state} title={labels.title ?? "Cross filter"}>
    <section data-view="CrossFilterView" className={resolveAnalyticsAppearanceClassName(appearance)}>
      {safeFilters.map((filter) => <article key={filter.id} className="grid gap-3 rounded-lg bg-muted/40 p-4">
        <dl>{filter.dimensions.map((dimension) => <div key={dimension.dimensionId} className="flex gap-2">
          <dt>{dimension.dimensionId}</dt><dd>{dimension.selectedValues.map(String).join(", ")}</dd>
        </div>)}</dl>
        {canApply ? <Button data-action="apply-cross-filter" onClick={() => actions?.custom?.applyCrossFilter?.({
          filterId: filter.id, dimensions: cloneJsonSnapshot(filter.dimensions), expectedRevision: filter.expectedRevision,
        })}>Apply cross filter</Button> : null}
      </article>)}
    </section>
  </BusinessSurface>;
}
export const crossFilterViewDescriptor = defineAnalyticsGovernanceDescriptor({
  name: "CrossFilterView", description: "Applies supplied selected values across declared dimensions.",
  capabilities: ["cross-filter", "dimension-values", "expected-revision"], actions: ["applyCrossFilter"],
  variants: ["dimension-chips", "filter-matrix"], baseComponents: ["Button"],
  useWhen: "Cross-filter dimensions and values are supplied explicitly.", avoidWhen: "The client would infer linked dimensions from charts.",
});
