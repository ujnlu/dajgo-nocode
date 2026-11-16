import { useState } from "react";
import { Button } from "@/components/ui/button";
import type { BusinessPermissions } from "../../contracts";
import type {
  BatchBActions,
  BatchBAppearance,
  BatchBContentProps,
} from "../shared/batchB";
import {
  BatchBCard,
  BatchBFrame,
  batchBValue,
  defineBatchBDescriptor,
} from "../shared/batchB";
import { coreRecords } from "../shared";

const recipe = {
  name: "TreeView",
  role: "hierarchy-browser",
  itemRole: "tree-node",
  capability: "hierarchy-navigation",
  useWhen: "Nested business objects need parent-child navigation.",
  avoidWhen: "Relationships are non-hierarchical.",
  variants: ["default", "compact", "focused"],
  emptyLabel: "Hierarchy",
} as const;
export type TreeViewAppearance = BatchBAppearance;
export interface TreeViewActions {
  readonly toggleNode: {
    readonly nodeId: string;
    readonly expanded: boolean;
  };
  readonly selectNode: { readonly nodeId: string };
}
export interface TreeViewProps extends BatchBContentProps {
  readonly appearance?: TreeViewAppearance;
  readonly parentField?: string;
  readonly expandedIds?: readonly string[];
  readonly permissions: BusinessPermissions<TreeViewActions>;
  readonly actions?: BatchBActions<TreeViewActions>;
}
export function TreeView({
  records: suppliedRecords = [],
  fields,
  state,
  labels,
  appearance,
  summary,
  parentField = "parentId",
  expandedIds = [],
  permissions,
  actions,
}: TreeViewProps) {
  const records = coreRecords(suppliedRecords);
  const [localExpanded, setLocalExpanded] =
    useState<readonly string[]>(expandedIds);
  const items = records.map((record) => {
    const expanded = localExpanded.includes(record.id);
    const hasChildren = records.some(
      (candidate) => candidate.values[parentField] === record.id,
    );
    const parentId = record.values[parentField];
    return (
      <BatchBCard
        key={record.id}
        record={record}
        fields={fields}
        itemRole={recipe.itemRole}
        appearance={appearance}
        actions={
          <>
            {hasChildren &&
            permissions.actions?.toggleNode &&
            actions?.custom?.toggleNode ? (
              <Button
                type="button"
                variant="ghost"
                data-action="toggle-node"
                aria-expanded={expanded}
                onClick={() => {
                  const next = !expanded;
                  setLocalExpanded((current) =>
                    next
                      ? [...current, record.id]
                      : current.filter((id) => id !== record.id),
                  );
                  actions.custom?.toggleNode?.({
                    nodeId: record.id,
                    expanded: next,
                  });
                }}
              >
                {expanded
                  ? labels.collapse ?? "Collapse"
                  : labels.expand ?? "Expand"}
              </Button>
            ) : null}
            {permissions.actions?.selectNode &&
            actions?.custom?.selectNode ? (
              <Button
                type="button"
                data-action="select-node"
                onClick={() =>
                  actions.custom?.selectNode?.({ nodeId: record.id })
                }
              >
                {labels.select ?? "Select"}
              </Button>
            ) : null}
          </>
        }
      >
        <nav
          data-content="tree-node"
          data-parent-id={
            typeof parentId === "string" ? parentId : undefined
          }
          aria-label={String(batchBValue(record, fields))}
        />
      </BatchBCard>
    );
  });
  return (
    <BatchBFrame
      recipe={recipe}
      state={state}
      labels={labels}
      appearance={appearance}
      summary={summary}
      items={items}
    />
  );
}
export const treeViewDescriptor = defineBatchBDescriptor(recipe, [
  "toggleNode",
  "selectNode",
]);
