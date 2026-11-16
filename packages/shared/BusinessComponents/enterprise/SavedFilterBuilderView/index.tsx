import { Badge } from "@/components/ui/badge";
import { Button } from "@/components/ui/button";
import { BusinessSurface } from "../../shared";
import { type AnalyticsGovernanceBaseProps, cloneJsonSnapshot, defineAnalyticsGovernanceDescriptor, hasCompleteAnalyticsAuthority, type JsonValue, resolveAnalyticsAppearanceClassName } from "../shared/analyticsModels";

export interface SavedFilter {
  readonly id: string; readonly name: string; readonly clauses: readonly JsonValue[];
  readonly status: string; readonly expectedRevision: string;
}
export interface SavedFilterBuilderViewActions {
  readonly saveFilter: {
    readonly filterId: string; readonly name: string; readonly clauses: readonly JsonValue[];
    readonly expectedStatus: string; readonly expectedRevision: string;
  };
}
export type SavedFilterBuilderViewVariant = "clause-builder" | "saved-filter-list";
export interface SavedFilterBuilderViewProps extends AnalyticsGovernanceBaseProps<SavedFilterBuilderViewActions, SavedFilterBuilderViewVariant> {
  readonly filters: readonly SavedFilter[];
}
export function SavedFilterBuilderView({ filters, state, labels, permissions, actions, appearance }: SavedFilterBuilderViewProps) {
  const safeFilters = cloneJsonSnapshot(filters);
  const canSave = hasCompleteAnalyticsAuthority(
    safeFilters.map(({ id }) => id),
    safeFilters.map(({ name }) => name),
    safeFilters.map(({ status }) => status),
    safeFilters.map(({ expectedRevision }) => expectedRevision),
    safeFilters.map(({ clauses }) => clauses),
  ) && permissions.actions?.saveFilter === true && actions?.custom?.saveFilter !== undefined;
  return <BusinessSurface state={state} title={labels.title ?? "Saved filters"}>
    <section data-view="SavedFilterBuilderView" className={resolveAnalyticsAppearanceClassName(appearance)}>
      {safeFilters.map((filter) => <article key={filter.id} className="grid gap-3 rounded-lg border p-4">
        <header className="flex justify-between"><strong>{filter.name}</strong><Badge variant="outline">{filter.status}</Badge></header>
        <ol>{filter.clauses.map((clause, index) => <li key={index}><code>{JSON.stringify(clause)}</code></li>)}</ol>
        {canSave ? <Button data-action="save-filter" onClick={() => actions?.custom?.saveFilter?.({
          filterId: filter.id, name: filter.name, clauses: cloneJsonSnapshot(filter.clauses),
          expectedStatus: filter.status, expectedRevision: filter.expectedRevision,
        })}>Save filter</Button> : null}
      </article>)}
    </section>
  </BusinessSurface>;
}
export const savedFilterBuilderViewDescriptor = defineAnalyticsGovernanceDescriptor({
  name: "SavedFilterBuilderView", description: "Reviews and saves detached JSON-safe filter clauses.",
  capabilities: ["saved-filters", "json-safe-clauses", "expected-revision"], actions: ["saveFilter"],
  variants: ["clause-builder", "saved-filter-list"], baseComponents: ["Badge", "Button"],
  useWhen: "Filter clauses are supplied under a stable schema.", avoidWhen: "Arbitrary executable predicates are required.",
});
