import { Badge } from "@/components/ui/badge";
import { Button } from "@/components/ui/button";
import { Card, CardContent } from "@/components/ui/card";
import { BusinessSurface } from "../../shared";
import {
  defineEnterpriseServiceDescriptor,
  type EnterpriseServiceBaseProps,
  resolveServiceAppearanceClassName,
  resolveServiceSlotClassName,
  resolveServiceVariantClassName,
  snapshotReadyServiceFacts,
} from "../shared/serviceModels";

export interface WorkflowStep {
  readonly id: string;
  readonly label: string;
  readonly status: string;
  readonly targetStepId?: string;
}
export interface ServiceWorkflow {
  readonly id: string;
  readonly title: string;
  readonly status: string;
  readonly currentStepId: string;
  readonly steps: readonly WorkflowStep[];
}
export interface WorkflowStepperViewActions {
  readonly advance: {
    readonly workflowId: string;
    readonly fromStepId: string;
    readonly targetStepId: string;
    readonly expectedStatus: string;
  };
}
export type WorkflowStepperViewVariant = "horizontal" | "vertical";
export interface WorkflowStepperViewProps
  extends EnterpriseServiceBaseProps<
    WorkflowStepperViewActions,
    WorkflowStepperViewVariant
  > {
  readonly workflows: readonly ServiceWorkflow[];
}

export function WorkflowStepperView({
  workflows,
  state,
  labels,
  permissions,
  actions,
  appearance,
}: WorkflowStepperViewProps) {
  const safeWorkflows = snapshotReadyServiceFacts(state, workflows, []);
  const canAdvance =
    permissions.actions?.advance === true &&
    actions?.custom?.advance !== undefined;
  return (
    <BusinessSurface state={state} title={labels.title ?? "Workflows"}>
      <section
        data-view="WorkflowStepperView"
        data-enterprise-task="workflow-stepper"
        data-layout={appearance?.variant ?? "horizontal"}
        className={resolveServiceSlotClassName(
          appearance,
          "root",
          resolveServiceAppearanceClassName(
            appearance,
            resolveServiceVariantClassName(
              appearance?.variant ?? "horizontal",
            ),
          ),
        )}
      >
        {safeWorkflows.map((workflow) => (
          <Card
            key={workflow.id}
            className={resolveServiceSlotClassName(appearance, "item")}
          >
            <CardContent
              className={resolveServiceSlotClassName(
                appearance,
                "content",
                "grid gap-3",
              )}
            >
              <div className="flex items-center justify-between gap-2">
                <strong
                  className={resolveServiceSlotClassName(
                    appearance,
                    "heading",
                  )}
                >
                  {workflow.title}
                </strong>
                <Badge
                  variant="outline"
                  className={resolveServiceSlotClassName(
                    appearance,
                    "status",
                  )}
                >
                  {workflow.status}
                </Badge>
              </div>
              <ol
                className={resolveServiceSlotClassName(
                  appearance,
                  "metadata",
                  "flex flex-wrap gap-3",
                )}
              >
                {workflow.steps.map((step) => {
                  const isCurrent = step.id === workflow.currentStepId;
                  const targetStepId = step.targetStepId;
                  const hasDeclaredTarget =
                    targetStepId !== undefined &&
                    targetStepId !== step.id &&
                    workflow.steps.some(
                      (candidate) => candidate.id === targetStepId,
                    );
                  return (
                    <li
                      key={step.id}
                      aria-current={isCurrent ? "step" : undefined}
                      className="grid min-w-32 gap-2 border-l pl-3"
                    >
                      <span>{step.label}</span>
                      <Badge variant={isCurrent ? "default" : "secondary"}>
                        {step.status}
                      </Badge>
                      {canAdvance &&
                      isCurrent &&
                      targetStepId &&
                      hasDeclaredTarget ? (
                        <Button
                          type="button"
                          data-action="advance"
                          className={resolveServiceSlotClassName(
                            appearance,
                            "actions",
                          )}
                          onClick={() =>
                            actions?.custom?.advance?.({
                              workflowId: workflow.id,
                              fromStepId: step.id,
                              targetStepId,
                              expectedStatus: workflow.status,
                            })
                          }
                        >
                          {labels.advance ?? "Advance"}
                        </Button>
                      ) : null}
                    </li>
                  );
                })}
              </ol>
            </CardContent>
          </Card>
        ))}
      </section>
    </BusinessSurface>
  );
}

export const workflowStepperViewDescriptor =
  defineEnterpriseServiceDescriptor<WorkflowStepperViewActions>({
    name: "WorkflowStepperView",
    description:
      "Workflow steps with an explicit current step and declared next target.",
    capabilities: ["workflow-steps", "current-step", "target-transition"],
    actions: ["advance"],
    requiredInputs: ["workflows"],
    variants: ["horizontal", "vertical"],
    baseComponents: ["Card", "Badge", "Button"],
    useWhen: "A host-supplied workflow needs state-aware progression.",
    avoidWhen: "The current or target step is inferred rather than supplied.",
  });
