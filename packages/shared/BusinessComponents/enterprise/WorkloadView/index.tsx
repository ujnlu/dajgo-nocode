import { Button } from "@/components/ui/button";
import { BusinessSurface } from "../../shared";
import {
  defineEnterpriseWorkspaceDescriptor,
  type EnterpriseWorkspaceBaseProps,
  isFiniteNonNegative,
  resolveWorkspaceAppearanceClassName,
  resolveWorkspaceSlotClassName,
  snapshotReadyWorkspaceFacts,
} from "../shared/workspaceModels";

export interface WorkloadMember {
  readonly id: string;
  readonly label: string;
  readonly capacity: number;
  readonly assigned: number;
  readonly targetAssigned?: number;
}
export interface WorkloadViewActions {
  readonly rebalance: {
    readonly memberId: string;
    readonly expectedAssigned: number;
    readonly targetAssigned: number;
  };
}
export type WorkloadViewVariant = "bars" | "table";
export interface WorkloadViewProps
  extends EnterpriseWorkspaceBaseProps<
    WorkloadViewActions,
    WorkloadViewVariant
  > {
  readonly members: readonly WorkloadMember[];
}
export function WorkloadView({
  members,
  state,
  labels,
  permissions,
  actions,
  appearance,
}: WorkloadViewProps) {
  const safeMembers = snapshotReadyWorkspaceFacts(state, members, []);
  return (
    <BusinessSurface state={state} title={labels.title ?? "Workload"}>
      <section
        data-view="WorkloadView"
        className={resolveWorkspaceAppearanceClassName(
          appearance,
          appearance?.variant === "table"
            ? "grid divide-y"
            : "grid md:grid-cols-2",
        )}
      >
        {safeMembers.map((member) => {
          const targetAssigned = member.targetAssigned;
          const valid =
            isFiniteNonNegative(member.capacity) &&
            member.capacity > 0 &&
            isFiniteNonNegative(member.assigned);
          const targetValid =
            targetAssigned !== undefined &&
            isFiniteNonNegative(targetAssigned) &&
            targetAssigned <= member.capacity;
          return (
            <article
              key={member.id}
              data-member-id={member.id}
              data-item
              className={resolveWorkspaceSlotClassName(appearance, "item", "")}
            >
              <h3>{member.label}</h3>
              {valid ? (
                <meter
                  min={0}
                  max={member.capacity}
                  value={Math.min(member.assigned, member.capacity)}
                >
                  {member.assigned}
                </meter>
              ) : (
                <span>{labels.invalidCapacity ?? "Invalid capacity"}</span>
              )}
              {valid &&
              targetValid &&
              permissions.actions?.rebalance &&
              actions?.custom?.rebalance ? (
                <Button
                  type="button"
                  className={resolveWorkspaceSlotClassName(
                    appearance,
                    "actions",
                    "",
                  )}
                  onClick={() =>
                    actions.custom?.rebalance?.({
                      memberId: member.id,
                      expectedAssigned: member.assigned,
                      targetAssigned,
                    })
                  }
                >
                  {labels.rebalance ?? "Rebalance"}
                </Button>
              ) : null}
            </article>
          );
        })}
      </section>
    </BusinessSurface>
  );
}
export type WorkloadViewAppearance = WorkloadViewProps["appearance"];
export const workloadViewDescriptor =
  defineEnterpriseWorkspaceDescriptor<WorkloadViewActions>({
    name: "WorkloadView",
    description: "Finite supplied capacity and assignment facts.",
    capabilities: ["workload-capacity"],
    actions: ["rebalance"],
    requiredInputs: ["members"],
    variants: ["bars", "table"],
    baseComponents: ["Button"],
    useWhen: "Capacity, assignments, and targets are supplied.",
    avoidWhen: "Target allocation would need to be generated.",
  });
