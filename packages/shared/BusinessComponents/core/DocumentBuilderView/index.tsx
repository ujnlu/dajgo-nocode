import { useState } from "react";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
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

const recipe = {
  name: "DocumentBuilderView",
  role: "document-composer",
  itemRole: "document-section",
  capability: "document-assembly",
  useWhen: "Structured sections are assembled into a business document.",
  avoidWhen: "Content is only being printed or read.",
  variants: ["default", "compact", "focused"],
  emptyLabel: "Document",
} as const;
export type DocumentBuilderViewAppearance = BatchBAppearance;
export interface DocumentBuilderViewActions {
  readonly editSection: {
    readonly sectionId: string;
    readonly content: string;
  };
  readonly reorderSection: {
    readonly sectionId: string;
    readonly direction: "up" | "down";
  };
}
export interface DocumentBuilderViewProps extends BatchBContentProps {
  readonly appearance?: DocumentBuilderViewAppearance;
  readonly permissions: BusinessPermissions<DocumentBuilderViewActions>;
  readonly actions?: BatchBActions<DocumentBuilderViewActions>;
}
export function DocumentBuilderView({
  records = [],
  fields,
  state,
  labels,
  appearance,
  summary,
  permissions,
  actions,
}: DocumentBuilderViewProps) {
  const [drafts, setDrafts] = useState<Readonly<Record<string, string>>>({});
  const items = records.map((record) => {
    const content = drafts[record.id] ?? String(batchBValue(record, fields));
    return (
      <BatchBCard
        key={record.id}
        record={record}
        fields={fields}
        itemRole={recipe.itemRole}
        appearance={appearance}
        actions={
          <>
            {permissions.actions?.editSection &&
            actions?.custom?.editSection ? (
              <Button
                type="button"
                data-action="edit-section"
                onClick={() =>
                  actions.custom?.editSection?.({
                    sectionId: record.id,
                    content,
                  })
                }
              >
                {labels.save ?? "Save section"}
              </Button>
            ) : null}
            {permissions.actions?.reorderSection &&
            actions?.custom?.reorderSection
              ? (["up", "down"] as const).map((direction) => (
                  <Button
                    key={direction}
                    type="button"
                    variant="ghost"
                    data-action={`move-section-${direction}`}
                    onClick={() =>
                      actions.custom?.reorderSection?.({
                        sectionId: record.id,
                        direction,
                      })
                    }
                  >
                    {labels[direction] ?? direction}
                  </Button>
                ))
              : null}
          </>
        }
      >
        <Input
          value={content}
          data-document-section={record.id}
          aria-label={`${labels.section ?? "Section"} ${record.id}`}
          onChange={(event) =>
            setDrafts((current) => ({
              ...current,
              [record.id]: event.currentTarget.value,
            }))
          }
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
export const documentBuilderViewDescriptor = defineBatchBDescriptor(recipe, [
  "editSection",
  "reorderSection",
]);
