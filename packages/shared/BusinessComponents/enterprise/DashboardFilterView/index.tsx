import { Button } from "@/components/ui/button";
import { Card, CardContent } from "@/components/ui/card";
import { BusinessSurface } from "../../shared";
import { type AnalyticsGovernanceBaseProps, cloneJsonSnapshot, defineAnalyticsGovernanceDescriptor, hasCompleteAnalyticsAuthority, type JsonValue, resolveAnalyticsAppearanceClassName } from "../shared/analyticsModels";

export interface DeclaredDashboardFilter {
  readonly id: string; readonly dashboardId: string; readonly filterSnapshot: JsonValue; readonly expectedRevision: string;
}
export interface DashboardFilterViewActions {
  readonly applyDashboardFilter: {
    readonly filterId: string; readonly dashboardId: string; readonly filterSnapshot: JsonValue; readonly expectedRevision: string;
  };
}
export type DashboardFilterViewVariant = "filter-bar" | "filter-card";
export interface DashboardFilterViewProps extends AnalyticsGovernanceBaseProps<DashboardFilterViewActions, DashboardFilterViewVariant> {
  readonly filters: readonly DeclaredDashboardFilter[];
}
export function DashboardFilterView({ filters, state, labels, permissions, actions, appearance }: DashboardFilterViewProps) {
  const safeFilters = cloneJsonSnapshot(filters);
  const canApply = hasCompleteAnalyticsAuthority(
    safeFilters.map(({ id }) => id),
    safeFilters.map(({ dashboardId }) => dashboardId),
    safeFilters.map(({ expectedRevision }) => expectedRevision),
  ) && permissions.actions?.applyDashboardFilter === true && actions?.custom?.applyDashboardFilter !== undefined;
  return <BusinessSurface state={state} title={labels.title ?? "Dashboard filters"}>
    <section data-view="DashboardFilterView" className={resolveAnalyticsAppearanceClassName(appearance)}>
      {safeFilters.map((filter) => <Card key={filter.id}><CardContent className="flex flex-wrap items-center justify-between gap-3">
        <div><strong>{filter.dashboardId}</strong><pre className="text-xs">{JSON.stringify(filter.filterSnapshot)}</pre></div>
        {canApply ? <Button data-action="apply-dashboard-filter" onClick={() => actions?.custom?.applyDashboardFilter?.({
          filterId: filter.id, dashboardId: filter.dashboardId,
          filterSnapshot: cloneJsonSnapshot(filter.filterSnapshot), expectedRevision: filter.expectedRevision,
        })}>Apply dashboard filter</Button> : null}
      </CardContent></Card>)}
    </section>
  </BusinessSurface>;
}
export const dashboardFilterViewDescriptor = defineAnalyticsGovernanceDescriptor({
  name: "DashboardFilterView", description: "Applies a detached supplied filter snapshot to an identified dashboard.",
  capabilities: ["dashboard-filter", "snapshot", "dashboard-identity"], actions: ["applyDashboardFilter"],
  variants: ["filter-bar", "filter-card"], baseComponents: ["Card", "Button"],
  useWhen: "Dashboard filter state is serialized by an authoritative host.", avoidWhen: "Filters contain executable or non-JSON values.",
});
