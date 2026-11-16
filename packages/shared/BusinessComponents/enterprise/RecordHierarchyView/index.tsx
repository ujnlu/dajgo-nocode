import { Button } from "@/components/ui/button";
import { BusinessSurface } from "../../shared";
import {
  type AnalyticsGovernanceBaseProps,
  buildDeclaredRecordHierarchy,
  type DeclaredHierarchyNode,
  type DeclaredHierarchyRecord,
  defineAnalyticsGovernanceDescriptor,
  resolveAnalyticsAppearanceClassName,
} from "../shared/analyticsModels";

export interface RecordHierarchyViewActions {
  readonly openRecord: { readonly recordId: string; readonly parentId?: string };
}
export type RecordHierarchyViewVariant = "tree" | "indented-list";
export interface RecordHierarchyViewProps
  extends AnalyticsGovernanceBaseProps<RecordHierarchyViewActions, RecordHierarchyViewVariant> {
  readonly records: readonly DeclaredHierarchyRecord[];
}

function HierarchyNode({
  node, canOpen, open,
}: {
  readonly node: DeclaredHierarchyNode<DeclaredHierarchyRecord>;
  readonly canOpen: boolean;
  readonly open: (record: DeclaredHierarchyRecord) => void;
}) {
  return <li data-record-id={node.record.id} className="border-l pl-3">
    <div className="flex items-center justify-between gap-2 py-2">
      <span>{node.record.label}</span>
      {canOpen ? <Button variant="ghost" data-action="open-record" onClick={() => open(node.record)}>Open</Button> : null}
    </div>
    {node.children.length > 0 ? <ul>{node.children.map((child) =>
      <HierarchyNode key={child.record.id} node={child} canOpen={canOpen} open={open} />)}</ul> : null}
  </li>;
}

export function RecordHierarchyView({
  records, state, labels, permissions, actions, appearance,
}: RecordHierarchyViewProps) {
  const hierarchy = buildDeclaredRecordHierarchy(records);
  const canOpen = permissions.actions?.openRecord === true &&
    actions?.custom?.openRecord !== undefined;
  const open = (record: DeclaredHierarchyRecord) =>
    actions?.custom?.openRecord?.({ recordId: record.id, parentId: record.parentId });
  return (
    <BusinessSurface state={state} title={labels.title ?? "Record hierarchy"}>
      <section data-view="RecordHierarchyView" className={resolveAnalyticsAppearanceClassName(appearance)}>
        <ul>{hierarchy.roots.map((root) =>
          <HierarchyNode key={root.record.id} node={root} canOpen={canOpen} open={open} />)}</ul>
        {hierarchy.orphans.length > 0 ? <aside aria-label="Orphan records">{hierarchy.orphans.map((record) =>
          <div key={record.id} data-record-id={record.id}>{record.label}</div>)}</aside> : null}
      </section>
    </BusinessSurface>
  );
}

export const recordHierarchyViewDescriptor = defineAnalyticsGovernanceDescriptor({
  name: "RecordHierarchyView",
  description: "Renders declared acyclic parent identities and reports orphan records.",
  capabilities: ["record-hierarchy", "parent-identity", "orphan-visibility"],
  actions: ["openRecord"],
  variants: ["tree", "indented-list"],
  baseComponents: ["Button"],
  useWhen: "Records arrive with explicit parent identifiers.",
  avoidWhen: "Hierarchy must be inferred from labels.",
});
