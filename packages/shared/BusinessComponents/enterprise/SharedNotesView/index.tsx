import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { BusinessSurface } from "../../shared";
import {
  defineEnterpriseWorkspaceDescriptor,
  type EnterpriseWorkspaceBaseProps,
  isFiniteNonNegative,
  isNonEmptyWorkspaceString,
  resolveWorkspaceAppearanceClassName,
  resolveWorkspaceSlotClassName,
  snapshotReadyWorkspaceFacts,
} from "../shared/workspaceModels";

export interface SharedNote {
  readonly id: string;
  readonly title: string;
  readonly content: string;
  readonly revision: number;
}
export interface SharedNotesViewActions {
  readonly editNote: {
    readonly noteId: string;
    readonly expectedRevision: number;
    readonly content: string;
  };
}
export type SharedNotesViewVariant = "notebook" | "list";
export interface SharedNotesViewProps
  extends EnterpriseWorkspaceBaseProps<
    SharedNotesViewActions,
    SharedNotesViewVariant
  > {
  readonly notes: readonly SharedNote[];
  readonly drafts: Readonly<Record<string, string>>;
  readonly onDraftChange?: (noteId: string, content: string) => void;
}
export function SharedNotesView({
  notes,
  drafts,
  onDraftChange,
  state,
  labels,
  permissions,
  actions,
  appearance,
}: SharedNotesViewProps) {
  const safeNotes = snapshotReadyWorkspaceFacts(state, notes, []);
  const safeDrafts = snapshotReadyWorkspaceFacts(
    state,
    drafts,
    Object.freeze(Object.create(null)) as Readonly<Record<string, string>>,
  );
  return (
    <BusinessSurface state={state} title={labels.title ?? "Shared notes"}>
      <section
        data-view="SharedNotesView"
        className={resolveWorkspaceAppearanceClassName(
          appearance,
          appearance?.variant === "notebook"
            ? "grid lg:grid-cols-[16rem_1fr]"
            : "grid divide-y",
        )}
      >
        {safeNotes.map((note) => {
          const content = Object.hasOwn(safeDrafts, note.id)
            ? safeDrafts[note.id]
            : note.content;
          return (
            <article
              key={note.id}
              data-note-id={note.id}
              data-item
              className={resolveWorkspaceSlotClassName(appearance, "item", "")}
            >
              <h3>{note.title}</h3>
              <Input
                value={content}
                aria-label={`${labels.note ?? "Note"} ${note.title}`}
                className={resolveWorkspaceSlotClassName(
                  appearance,
                  "input",
                  "",
                )}
                onChange={(event) =>
                  onDraftChange?.(note.id, event.currentTarget.value)
                }
              />
              {Number.isInteger(note.revision) &&
              isFiniteNonNegative(note.revision) &&
              isNonEmptyWorkspaceString(content) &&
              permissions.actions?.editNote &&
              actions?.custom?.editNote ? (
                <Button
                  type="button"
                  className={resolveWorkspaceSlotClassName(
                    appearance,
                    "actions",
                    "",
                  )}
                  onClick={() =>
                    actions.custom?.editNote?.({
                      noteId: note.id,
                      expectedRevision: note.revision,
                      content,
                    })
                  }
                >
                  {labels.save ?? "Save note"}
                </Button>
              ) : null}
            </article>
          );
        })}
      </section>
    </BusinessSurface>
  );
}
export type SharedNotesViewAppearance = SharedNotesViewProps["appearance"];
export const sharedNotesViewDescriptor =
  defineEnterpriseWorkspaceDescriptor<SharedNotesViewActions>({
    name: "SharedNotesView",
    description: "Controlled shared-note drafts with optimistic revision payloads.",
    capabilities: ["shared-notes"],
    actions: ["editNote"],
    requiredInputs: ["notes", "drafts", "onDraftChange"],
    variants: ["notebook", "list"],
    baseComponents: ["Input", "Button"],
    useWhen: "A host controls collaborative note drafts.",
    avoidWhen: "Revision authority is unavailable.",
  });
