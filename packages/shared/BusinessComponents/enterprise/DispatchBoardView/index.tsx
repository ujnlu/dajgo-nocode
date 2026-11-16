import { Badge } from "@/components/ui/badge";
import { Button } from "@/components/ui/button";
import { Card, CardContent } from "@/components/ui/card";
import { BusinessSurface } from "../../shared";
import {
  defineEnterpriseServiceDescriptor,
  type EnterpriseServiceBaseProps,
  isValidServiceTimeRange,
  resolveServiceAppearanceClassName,
  resolveServiceSlotClassName,
  resolveServiceVariantClassName,
  snapshotReadyServiceFacts,
} from "../shared/serviceModels";

export interface DispatchJob {
  readonly id: string;
  readonly title: string;
  readonly status: string;
  readonly assigneeId?: string;
  readonly targetAgentId: string;
  readonly targetAgentLabel: string;
  readonly scheduledStart: string;
  readonly scheduledEnd: string;
}
export interface DispatchBoardViewActions {
  readonly dispatch: {
    readonly jobId: string;
    readonly targetAgentId: string;
    readonly expectedAssigneeId?: string;
    readonly expectedStatus: string;
    readonly scheduledStart: string;
    readonly scheduledEnd: string;
  };
}
export type DispatchBoardViewVariant = "board" | "compact";
export interface DispatchBoardViewProps
  extends EnterpriseServiceBaseProps<
    DispatchBoardViewActions,
    DispatchBoardViewVariant
  > {
  readonly jobs: readonly DispatchJob[];
}

export function DispatchBoardView({
  jobs,
  state,
  labels,
  permissions,
  actions,
  appearance,
}: DispatchBoardViewProps) {
  const safeJobs = snapshotReadyServiceFacts(state, jobs, []);
  const canDispatch =
    permissions.actions?.dispatch === true &&
    actions?.custom?.dispatch !== undefined;
  return (
    <BusinessSurface state={state} title={labels.title ?? "Dispatch board"}>
      <section
        data-view="DispatchBoardView"
        data-enterprise-task="service-dispatch"
        data-layout={appearance?.variant ?? "board"}
        className={resolveServiceSlotClassName(
          appearance,
          "root",
          resolveServiceAppearanceClassName(
            appearance,
            resolveServiceVariantClassName(appearance?.variant ?? "board"),
          ),
        )}
      >
        <div
          className={resolveServiceSlotClassName(
            appearance,
            "content",
            "grid gap-4 md:grid-cols-2",
          )}
        >
          {safeJobs.map((job) => {
            const hasValidSchedule = isValidServiceTimeRange(
              job.scheduledStart,
              job.scheduledEnd,
            );
            return (
            <Card
              key={job.id}
              data-job-id={job.id}
              className={resolveServiceSlotClassName(appearance, "item")}
            >
              <CardContent className="grid gap-2">
                <div className="flex items-center justify-between gap-2">
                  <strong
                    className={resolveServiceSlotClassName(
                      appearance,
                      "heading",
                    )}
                  >
                    {job.title}
                  </strong>
                  <Badge
                    variant="outline"
                    className={resolveServiceSlotClassName(
                      appearance,
                      "status",
                    )}
                  >
                    {job.status}
                  </Badge>
                </div>
                <span>{job.targetAgentLabel}</span>
                {hasValidSchedule ? (
                  <span
                    className={resolveServiceSlotClassName(
                      appearance,
                      "metadata",
                    )}
                  >
                    <time dateTime={job.scheduledStart}>
                      {job.scheduledStart}
                    </time>
                    {" – "}
                    <time dateTime={job.scheduledEnd}>{job.scheduledEnd}</time>
                  </span>
                ) : (
                  <span
                    className={resolveServiceSlotClassName(
                      appearance,
                      "metadata",
                    )}
                  >
                    {job.scheduledStart} – {job.scheduledEnd}
                  </span>
                )}
                {canDispatch && hasValidSchedule ? (
                  <Button
                    type="button"
                    data-action="dispatch"
                    className={resolveServiceSlotClassName(
                      appearance,
                      "actions",
                    )}
                    onClick={() =>
                      actions?.custom?.dispatch?.({
                        jobId: job.id,
                        targetAgentId: job.targetAgentId,
                        expectedAssigneeId: job.assigneeId,
                        expectedStatus: job.status,
                        scheduledStart: job.scheduledStart,
                        scheduledEnd: job.scheduledEnd,
                      })
                    }
                  >
                    {labels.dispatch ?? "Dispatch"}
                  </Button>
                ) : null}
              </CardContent>
            </Card>
            );
          })}
        </div>
      </section>
    </BusinessSurface>
  );
}

export const dispatchBoardViewDescriptor =
  defineEnterpriseServiceDescriptor<DispatchBoardViewActions>({
    name: "DispatchBoardView",
    description:
      "Scheduled service jobs with supplied assignee targets and time facts.",
    capabilities: ["dispatch-board", "schedule-facts", "dispatch-intent"],
    actions: ["dispatch"],
    requiredInputs: ["jobs"],
    variants: ["board", "compact"],
    baseComponents: ["Card", "Badge", "Button"],
    useWhen: "Supplied jobs need host-authorized dispatch.",
    avoidWhen: "Assignee or schedule would need to be inferred.",
  });
