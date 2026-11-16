import { Badge } from "@/components/ui/badge";
import { Button } from "@/components/ui/button";
import { BusinessSurface } from "../../shared";
import {
  defineEnterpriseWorkspaceDescriptor,
  type EnterpriseWorkspaceBaseProps,
  resolveWorkspaceAppearanceClassName,
  resolveWorkspaceSlotClassName,
  snapshotReadyWorkspaceFacts,
} from "../shared/workspaceModels";

export interface PresenceMember {
  readonly id: string;
  readonly name: string;
  readonly status: "online" | "away" | "offline";
  readonly nextStatus?: "online" | "away" | "offline";
}
export interface PresenceViewActions {
  readonly setPresence: {
    readonly memberId: string;
    readonly expectedStatus: PresenceMember["status"];
    readonly nextStatus: PresenceMember["status"];
  };
}
export type PresenceViewVariant = "avatars" | "roster";
export interface PresenceViewProps
  extends EnterpriseWorkspaceBaseProps<
    PresenceViewActions,
    PresenceViewVariant
  > {
  readonly members: readonly PresenceMember[];
}
export function PresenceView({
  members,
  state,
  labels,
  permissions,
  actions,
  appearance,
}: PresenceViewProps) {
  const safeMembers = snapshotReadyWorkspaceFacts(state, members, []);
  const isPresenceStatus = (
    value: unknown,
  ): value is PresenceMember["status"] =>
    value === "online" || value === "away" || value === "offline";
  return (
    <BusinessSurface state={state} title={labels.title ?? "Presence"}>
      <ul
        data-view="PresenceView"
        aria-live="polite"
        className={resolveWorkspaceAppearanceClassName(
          appearance,
          appearance?.variant === "avatars" ? "flex flex-wrap" : "grid divide-y",
        )}
      >
        {safeMembers.map((member) => {
          const nextStatus = member.nextStatus;
          return (
          <li
            key={member.id}
            data-member-id={member.id}
            data-item
            className={resolveWorkspaceSlotClassName(appearance, "item", "")}
          >
            <span>{member.name}</span>
            <Badge
              variant={member.status === "online" ? "default" : "secondary"}
              className={resolveWorkspaceSlotClassName(
                appearance,
                "status",
                "",
              )}
            >
              {member.status}
            </Badge>
            {isPresenceStatus(member.status) &&
            isPresenceStatus(nextStatus) &&
            permissions.actions?.setPresence &&
            actions?.custom?.setPresence ? (
              <Button
                type="button"
                className={resolveWorkspaceSlotClassName(
                  appearance,
                  "actions",
                  "",
                )}
                onClick={() =>
                  actions.custom?.setPresence?.({
                    memberId: member.id,
                    expectedStatus: member.status,
                    nextStatus,
                  })
                }
              >
                {labels.update ?? "Update presence"}
              </Button>
            ) : null}
          </li>
          );
        })}
      </ul>
    </BusinessSurface>
  );
}
export type PresenceViewAppearance = PresenceViewProps["appearance"];
export const presenceViewDescriptor =
  defineEnterpriseWorkspaceDescriptor<PresenceViewActions>({
    name: "PresenceView",
    description: "Supplied member presence with explicit optimistic status intent.",
    capabilities: ["team-presence"],
    actions: ["setPresence"],
    requiredInputs: ["members"],
    variants: ["avatars", "roster"],
    baseComponents: ["Badge", "Button"],
    useWhen: "Presence facts and next states are supplied.",
    avoidWhen: "Presence should be guessed from activity.",
  });
