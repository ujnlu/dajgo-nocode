import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { BusinessSurface } from "../../shared";
import {
  defineEnterpriseWorkspaceDescriptor,
  type EnterpriseWorkspaceBaseProps,
  isFiniteNonNegative,
  isNonEmptyWorkspaceString,
  isOptionalWorkspaceString,
  isStrictWorkspaceTimestamp,
  resolveWorkspaceAppearanceClassName,
  resolveWorkspaceSlotClassName,
  snapshotReadyWorkspaceFacts,
} from "../shared/workspaceModels";

export interface MeetingNote {
  readonly id: string;
  readonly title: string;
  readonly occurredAt: string;
  readonly summary: string;
  readonly revision: number;
}
export interface MeetingNotesViewActions {
  readonly addActionItem: {
    readonly meetingId: string;
    readonly expectedMeetingRevision: number;
    readonly occurredAt: string;
    readonly content: string;
    readonly assigneeId?: string;
  };
}
export type MeetingNotesViewVariant = "minutes" | "cards";
export interface MeetingNotesViewProps
  extends EnterpriseWorkspaceBaseProps<
    MeetingNotesViewActions,
    MeetingNotesViewVariant
  > {
  readonly meetings: readonly MeetingNote[];
  readonly draft: string;
  readonly assigneeId?: string;
  readonly onDraftChange?: (draft: string) => void;
}
export function MeetingNotesView({
  meetings,
  draft,
  assigneeId,
  onDraftChange,
  state,
  labels,
  permissions,
  actions,
  appearance,
}: MeetingNotesViewProps) {
  const safeMeetings = snapshotReadyWorkspaceFacts(state, meetings, []);
  return (
    <BusinessSurface state={state} title={labels.title ?? "Meeting notes"}>
      <section
        data-view="MeetingNotesView"
        className={resolveWorkspaceAppearanceClassName(
          appearance,
          appearance?.variant === "cards"
            ? "grid sm:grid-cols-2"
            : "grid divide-y",
        )}
      >
        {safeMeetings.map((meeting) => (
          <article
            key={meeting.id}
            data-meeting-id={meeting.id}
            data-item
            className={resolveWorkspaceSlotClassName(appearance, "item", "")}
          >
            <h3>{meeting.title}</h3>
            <p>{meeting.summary}</p>
            {isStrictWorkspaceTimestamp(meeting.occurredAt) ? (
              <time dateTime={meeting.occurredAt}>{meeting.occurredAt}</time>
            ) : null}
            <Input
              value={draft}
              aria-label={labels.actionItem ?? "Action item"}
              className={resolveWorkspaceSlotClassName(
                appearance,
                "input",
                "",
              )}
              onChange={(event) => onDraftChange?.(event.currentTarget.value)}
            />
            {isNonEmptyWorkspaceString(draft) &&
            isStrictWorkspaceTimestamp(meeting.occurredAt) &&
            Number.isInteger(meeting.revision) &&
            isFiniteNonNegative(meeting.revision) &&
            isOptionalWorkspaceString(assigneeId) &&
            permissions.actions?.addActionItem &&
            actions?.custom?.addActionItem ? (
              <Button
                type="button"
                className={resolveWorkspaceSlotClassName(
                  appearance,
                  "actions",
                  "",
                )}
                onClick={() =>
                  actions.custom?.addActionItem?.({
                    meetingId: meeting.id,
                    expectedMeetingRevision: meeting.revision,
                    occurredAt: meeting.occurredAt,
                    content: draft,
                    assigneeId,
                  })
                }
              >
                {labels.add ?? "Add action item"}
              </Button>
            ) : null}
          </article>
        ))}
      </section>
    </BusinessSurface>
  );
}
export type MeetingNotesViewAppearance = MeetingNotesViewProps["appearance"];
export const meetingNotesViewDescriptor =
  defineEnterpriseWorkspaceDescriptor<MeetingNotesViewActions>({
    name: "MeetingNotesView",
    description: "Controlled meeting action-item drafting over supplied minutes.",
    capabilities: ["meeting-minutes", "action-items"],
    actions: ["addActionItem"],
    requiredInputs: ["meetings", "draft", "onDraftChange"],
    variants: ["minutes", "cards"],
    baseComponents: ["Input", "Button"],
    useWhen: "Meeting facts and an action-item draft are supplied.",
    avoidWhen: "Meeting content would need generation.",
  });
