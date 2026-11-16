import { Badge } from "@/components/ui/badge";
import { Button } from "@/components/ui/button";
import { BusinessSurface } from "../../shared";
import {
  type AIEnhancementBaseProps,
  type AISuppliedArtifact,
  aiSlotClassName,
  aiSlotsClassName,
  defineAIEnhancementDescriptor,
  hasCompleteAIActionFacts,
  hasCompleteAIActionList,
  hasCompleteAIActionRecord,
  prepareAIArtifacts,
  resolveAIAppearanceClassName,
} from "../shared/aiModels";

export interface GeneratedWorkflowStep {
  readonly id: string;
  readonly label: string;
  readonly targetState: string;
}
export interface WorkflowArtifact extends AISuppliedArtifact {
  readonly workflowId: string;
  readonly title: string;
  readonly steps: readonly GeneratedWorkflowStep[];
}
export interface WorkflowGeneratorViewActions {
  readonly applyWorkflow: {
    readonly artifactId: string;
    readonly workflowId: string;
    readonly steps: readonly GeneratedWorkflowStep[];
    readonly expectedWorkflowRevision: string;
    readonly expectedArtifactStatus: WorkflowArtifact["status"];
    readonly expectedArtifactRevision: string;
    readonly sourceIds: readonly string[];
  };
}
export interface WorkflowGeneratorViewProps
  extends AIEnhancementBaseProps<WorkflowGeneratorViewActions> {
  readonly workflowRevision: string;
  readonly proposals: readonly WorkflowArtifact[];
}

export function WorkflowGeneratorView({
  workflowRevision,
  proposals,
  state,
  labels,
  permissions,
  actions,
  appearance,
}: WorkflowGeneratorViewProps) {
  const artifacts = prepareAIArtifacts(
    state,
    proposals,
    (artifact) =>
      hasCompleteAIActionFacts(artifact.workflowId, artifact.title) &&
      hasCompleteAIActionList(artifact.steps, (step) =>
        hasCompleteAIActionRecord(step, ["id", "label", "targetState"]),
      ),
  );
  const apply = actions?.custom?.applyWorkflow;
  const canApply =
    hasCompleteAIActionFacts(workflowRevision) &&
    permissions.actions?.applyWorkflow === true && apply !== undefined;
  return (
    <BusinessSurface state={state} title={labels.title ?? "Workflow previews"}>
      <section
        data-view="WorkflowGeneratorView"
        data-enterprise-task="workflow-generation-preview"
        data-ai-preview="host-supplied"
        aria-label={labels.title ?? "Workflow previews"}
        className={resolveAIAppearanceClassName(appearance)}
      >
        <div
          className={aiSlotsClassName(
            appearance,
            ["content", "input"],
            "grid gap-3",
          )}
        >
          {artifacts.map((artifact) => (
          <article
            key={artifact.id}
            className={aiSlotClassName(
              appearance,
              "item",
              "grid gap-3 rounded-md border p-4",
            )}
          >
            <h3>{artifact.title}</h3>
            <ol>
              {artifact.steps.map((step) => (
                <li key={step.id}>
                  {step.label} → {step.targetState}
                </li>
              ))}
            </ol>
            <div className={aiSlotClassName(appearance, "metadata", "flex")}>
              <Badge variant="outline">{artifact.confidence}</Badge>
            </div>
            <div className={aiSlotClassName(appearance, "actions", "flex")}>
              {canApply && artifact.status === "ready" ? (
                <Button
                  type="button"
                  data-action="applyWorkflow"
                  onClick={() =>
                    apply({
                      artifactId: artifact.id,
                      workflowId: artifact.workflowId,
                      steps: artifact.steps,
                      expectedWorkflowRevision: workflowRevision,
                      expectedArtifactStatus: artifact.status,
                      expectedArtifactRevision: artifact.revision,
                      sourceIds: artifact.provenance.sourceIds,
                    })
                  }
                >
                  {labels.apply ?? "Apply workflow"}
                </Button>
              ) : null}
            </div>
          </article>
          ))}
        </div>
      </section>
    </BusinessSurface>
  );
}

export const workflowGeneratorViewDescriptor =
  defineAIEnhancementDescriptor<WorkflowGeneratorViewActions>({
    name: "WorkflowGeneratorView",
    description: "Host-supplied workflow previews with explicit application.",
    capabilities: ["workflow-preview", "step-inventory", "apply-intent"],
    actions: ["applyWorkflow"],
    requiredInputs: ["workflowRevision", "proposals"],
    baseComponents: ["Badge", "Button"],
    useWhen: "A generated workflow requires review before host application.",
    avoidWhen: "The component would create or activate workflow authority.",
  });
