import { Button } from "@/components/ui/button";
import { BusinessSurface } from "../../shared";
import {
  defineEnterpriseWorkspaceDescriptor,
  type EnterpriseWorkspaceBaseProps,
  isValidWorkspaceTimeRange,
  resolveWorkspaceAppearanceClassName,
  resolveWorkspaceSlotClassName,
  snapshotReadyWorkspaceFacts,
} from "../shared/workspaceModels";

export interface PlannedShift {
  readonly id: string;
  readonly label: string;
  readonly start: string;
  readonly end: string;
  readonly assigneeId?: string;
  readonly targetAssigneeId?: string;
}
export interface ShiftPlannerViewActions {
  readonly assignShift: {
    readonly shiftId: string;
    readonly start: string;
    readonly end: string;
    readonly expectedAssigneeId?: string;
    readonly targetAssigneeId: string;
  };
}
export type ShiftPlannerViewVariant = "calendar" | "roster";
export interface ShiftPlannerViewProps
  extends EnterpriseWorkspaceBaseProps<
    ShiftPlannerViewActions,
    ShiftPlannerViewVariant
  > {
  readonly shifts: readonly PlannedShift[];
}
export function ShiftPlannerView({
  shifts,
  state,
  labels,
  permissions,
  actions,
  appearance,
}: ShiftPlannerViewProps) {
  const safeShifts = snapshotReadyWorkspaceFacts(state, shifts, []);
  return (
    <BusinessSurface state={state} title={labels.title ?? "Shift planner"}>
      <ol
        data-view="ShiftPlannerView"
        className={resolveWorkspaceAppearanceClassName(
          appearance,
          appearance?.variant === "roster"
            ? "grid divide-y"
            : "grid grid-cols-7",
        )}
      >
        {safeShifts.map((shift) => {
          const validTime = isValidWorkspaceTimeRange(shift.start, shift.end);
          const targetAssigneeId = shift.targetAssigneeId;
          return (
            <li
              key={shift.id}
              data-shift-id={shift.id}
              data-item
              className={resolveWorkspaceSlotClassName(appearance, "item", "")}
            >
              <strong>{shift.label}</strong>
              {validTime ? (
                <span>
                  <time dateTime={shift.start}>{shift.start}</time>
                  {" – "}
                  <time dateTime={shift.end}>{shift.end}</time>
                </span>
              ) : (
                <span>{labels.invalidTime ?? "Invalid time"}</span>
              )}
              {validTime &&
              targetAssigneeId &&
              permissions.actions?.assignShift &&
              actions?.custom?.assignShift ? (
                <Button
                  type="button"
                  className={resolveWorkspaceSlotClassName(
                    appearance,
                    "actions",
                    "",
                  )}
                  onClick={() =>
                    actions.custom?.assignShift?.({
                      shiftId: shift.id,
                      start: shift.start,
                      end: shift.end,
                      expectedAssigneeId: shift.assigneeId,
                      targetAssigneeId,
                    })
                  }
                >
                  {labels.assign ?? "Assign"}
                </Button>
              ) : null}
            </li>
          );
        })}
      </ol>
    </BusinessSurface>
  );
}
export type ShiftPlannerViewAppearance = ShiftPlannerViewProps["appearance"];
export const shiftPlannerViewDescriptor =
  defineEnterpriseWorkspaceDescriptor<ShiftPlannerViewActions>({
    name: "ShiftPlannerView",
    description: "Valid supplied shift ranges and assignment candidates.",
    capabilities: ["shift-planning"],
    actions: ["assignShift"],
    requiredInputs: ["shifts"],
    variants: ["calendar", "roster"],
    baseComponents: ["Button"],
    useWhen: "Shift and assignee facts are supplied.",
    avoidWhen: "Times or assignees would need inference.",
  });
