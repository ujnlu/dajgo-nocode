import { Button } from "@/components/ui/button";
import { BusinessSurface } from "../../shared";
import {
  defineEnterpriseWorkspaceDescriptor,
  type EnterpriseWorkspaceBaseProps,
  resolveWorkspaceAppearanceClassName,
  resolveWorkspaceSlotClassName,
  snapshotReadyWorkspaceFacts,
} from "../shared/workspaceModels";

export interface TeamMember {
  readonly id: string;
  readonly name: string;
  readonly role: string;
}
export interface TeamMembersViewActions {
  readonly openMember: { readonly memberId: string };
}
export type TeamMembersViewVariant = "directory" | "cards";
export interface TeamMembersViewProps
  extends EnterpriseWorkspaceBaseProps<
    TeamMembersViewActions,
    TeamMembersViewVariant
  > {
  readonly members: readonly TeamMember[];
}
export function TeamMembersView({
  members,
  state,
  labels,
  permissions,
  actions,
  appearance,
}: TeamMembersViewProps) {
  const safeMembers = snapshotReadyWorkspaceFacts(state, members, []);
  return (
    <BusinessSurface state={state} title={labels.title ?? "Team"}>
      <section
        data-view="TeamMembersView"
        className={resolveWorkspaceAppearanceClassName(
          appearance,
          appearance?.variant === "cards"
            ? "grid sm:grid-cols-2"
            : "grid divide-y",
        )}
      >
        {safeMembers.map((member) => (
          <article
            key={member.id}
            data-member-id={member.id}
            data-item
            className={resolveWorkspaceSlotClassName(appearance, "item", "")}
          >
            <h3>{member.name}</h3>
            <p>{member.role}</p>
            {permissions.actions?.openMember &&
            actions?.custom?.openMember ? (
              <Button
                type="button"
                className={resolveWorkspaceSlotClassName(
                  appearance,
                  "actions",
                  "",
                )}
                onClick={() =>
                  actions.custom?.openMember?.({ memberId: member.id })
                }
              >
                {labels.open ?? "Open member"}
              </Button>
            ) : null}
          </article>
        ))}
      </section>
    </BusinessSurface>
  );
}
export type TeamMembersViewAppearance = TeamMembersViewProps["appearance"];
export const teamMembersViewDescriptor =
  defineEnterpriseWorkspaceDescriptor<TeamMembersViewActions>({
    name: "TeamMembersView",
    description: "Supplied team directory with explicit profile intent.",
    capabilities: ["team-directory"],
    actions: ["openMember"],
    requiredInputs: ["members"],
    variants: ["directory", "cards"],
    baseComponents: ["Button"],
    useWhen: "Known team members need a directory.",
    avoidWhen: "Membership would need inference.",
  });
