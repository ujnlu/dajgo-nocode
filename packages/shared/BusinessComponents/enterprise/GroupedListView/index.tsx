import { Button } from "@/components/ui/button";
import { BusinessSurface } from "../../shared";
import { type AnalyticsGovernanceBaseProps, type DeclaredGroup, defineAnalyticsGovernanceDescriptor, partitionDeclaredGroups, resolveAnalyticsAppearanceClassName } from "../shared/analyticsModels";

export interface GroupedListRecord { readonly id: string; readonly label: string; readonly groupId: string }
export interface GroupedListViewActions { readonly openRecord: { readonly recordId: string; readonly groupId: string } }
export type GroupedListViewVariant = "group-sections" | "group-columns";
export interface GroupedListViewProps extends AnalyticsGovernanceBaseProps<GroupedListViewActions, GroupedListViewVariant> {
  readonly groups: readonly DeclaredGroup[]; readonly records: readonly GroupedListRecord[];
}
export function GroupedListView({ groups, records, state, labels, permissions, actions, appearance }: GroupedListViewProps) {
  const partition = partitionDeclaredGroups(groups, records);
  const canOpen = permissions.actions?.openRecord === true && actions?.custom?.openRecord !== undefined;
  return <BusinessSurface state={state} title={labels.title ?? "Grouped records"}>
    <section data-view="GroupedListView" className={resolveAnalyticsAppearanceClassName(appearance, "grid gap-4 md:grid-cols-2")}>
      {partition.groups.map((group) => <article key={group.id} data-group-id={group.id} className="rounded-lg border">
        <h3 className="border-b p-3 font-semibold">{group.label}</h3>
        <ul>{group.records.map((record) => <li key={record.id} className="p-3">
          {canOpen ? <Button variant="ghost" data-action="open-record" onClick={() =>
            actions?.custom?.openRecord?.({ recordId: record.id, groupId: group.id })
          }>{record.label}</Button> : record.label}
        </li>)}</ul>
      </article>)}
      {partition.ungrouped.length > 0 ? <aside aria-label="Ungrouped records">{partition.ungrouped.map(({ id, label }) => <p key={id}>{label}</p>)}</aside> : null}
    </section>
  </BusinessSurface>;
}
export const groupedListViewDescriptor = defineAnalyticsGovernanceDescriptor({
  name: "GroupedListView", description: "Partitions records only by supplied group identities and exposes unmatched records.",
  capabilities: ["grouped-records", "group-identity", "ungrouped-visibility"], actions: ["openRecord"],
  variants: ["group-sections", "group-columns"], baseComponents: ["Button"],
  useWhen: "Groups and record group identities are declared.", avoidWhen: "Grouping depends on client-side aggregation.",
});
