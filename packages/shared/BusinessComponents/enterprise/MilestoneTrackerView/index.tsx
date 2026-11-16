import { Badge } from "@/components/ui/badge";
import { Button } from "@/components/ui/button";
import { BusinessSurface } from "../../shared";
import {
  defineEnterpriseWorkspaceDescriptor,
  type EnterpriseWorkspaceBaseProps,
  isNonEmptyWorkspaceString,
  isStrictWorkspaceTimestamp,
  resolveWorkspaceAppearanceClassName,
  resolveWorkspaceSlotClassName,
  snapshotReadyWorkspaceFacts,
} from "../shared/workspaceModels";

export interface ProjectMilestone {
  readonly id: string;
  readonly title: string;
  readonly dueAt: string;
  readonly status: string;
  readonly nextStatus?: string;
}
export interface MilestoneTrackerViewActions {
  readonly updateMilestone: {
    readonly milestoneId: string;
    readonly expectedStatus: string;
    readonly nextStatus: string;
    readonly dueAt: string;
  };
}
export type MilestoneTrackerViewVariant = "timeline" | "cards";
export interface MilestoneTrackerViewProps
  extends EnterpriseWorkspaceBaseProps<
    MilestoneTrackerViewActions,
    MilestoneTrackerViewVariant
  > {
  readonly milestones: readonly ProjectMilestone[];
}
export function MilestoneTrackerView({
  milestones,
  state,
  labels,
  permissions,
  actions,
  appearance,
}: MilestoneTrackerViewProps) {
  const safeMilestones = snapshotReadyWorkspaceFacts(state, milestones, []);
  return (
    <BusinessSurface state={state} title={labels.title ?? "Milestones"}>
      <ol
        data-view="MilestoneTrackerView"
        className={resolveWorkspaceAppearanceClassName(
          appearance,
          appearance?.variant === "cards"
            ? "grid md:grid-cols-2"
            : "grid border-l",
        )}
      >
        {safeMilestones.map((milestone) => {
          const nextStatus = milestone.nextStatus;
          return (
          <li
            key={milestone.id}
            data-milestone-id={milestone.id}
            data-item
            className={resolveWorkspaceSlotClassName(appearance, "item", "")}
          >
            <h3>{milestone.title}</h3>
            <Badge
              variant="outline"
              className={resolveWorkspaceSlotClassName(
                appearance,
                "status",
                "",
              )}
            >
              {milestone.status}
            </Badge>
            {isStrictWorkspaceTimestamp(milestone.dueAt) ? (
              <time dateTime={milestone.dueAt}>{milestone.dueAt}</time>
            ) : (
              <span>{labels.invalidTime ?? "Invalid time"}</span>
            )}
            {isNonEmptyWorkspaceString(milestone.status) &&
            isNonEmptyWorkspaceString(nextStatus) &&
            isStrictWorkspaceTimestamp(milestone.dueAt) &&
            permissions.actions?.updateMilestone &&
            actions?.custom?.updateMilestone ? (
              <Button
                type="button"
                className={resolveWorkspaceSlotClassName(
                  appearance,
                  "actions",
                  "",
                )}
                onClick={() =>
                  actions.custom?.updateMilestone?.({
                    milestoneId: milestone.id,
                    expectedStatus: milestone.status,
                    nextStatus,
                    dueAt: milestone.dueAt,
                  })
                }
              >
                {labels.update ?? "Update"}
              </Button>
            ) : null}
          </li>
          );
        })}
      </ol>
    </BusinessSurface>
  );
}
export type MilestoneTrackerViewAppearance =
  MilestoneTrackerViewProps["appearance"];
export const milestoneTrackerViewDescriptor =
  defineEnterpriseWorkspaceDescriptor<MilestoneTrackerViewActions>({
    name: "MilestoneTrackerView",
    description: "Project milestones with supplied valid due times and transitions.",
    capabilities: ["milestone-tracking"],
    actions: ["updateMilestone"],
    requiredInputs: ["milestones"],
    variants: ["timeline", "cards"],
    baseComponents: ["Badge", "Button"],
    useWhen: "Milestone facts and next statuses are supplied.",
    avoidWhen: "Dates or transitions would need inference.",
  });
