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
  prepareAIArtifacts,
  resolveAIAppearanceClassName,
} from "../shared/aiModels";

export interface RiskExplanationArtifact extends AISuppliedArtifact {
  readonly riskId: string;
  readonly label: string;
  readonly suppliedLevel: string;
  readonly explanation: string;
}
export interface AIRiskExplanationViewActions {
  readonly requestRiskReview: {
    readonly artifactId: string;
    readonly riskId: string;
    readonly suppliedLevel: string;
    readonly expectedStatus: RiskExplanationArtifact["status"];
    readonly expectedRevision: string;
    readonly sourceIds: readonly string[];
  };
}
export interface AIRiskExplanationViewProps
  extends AIEnhancementBaseProps<AIRiskExplanationViewActions> {
  readonly explanations: readonly RiskExplanationArtifact[];
}

export function AIRiskExplanationView({
  explanations,
  state,
  labels,
  permissions,
  actions,
  appearance,
}: AIRiskExplanationViewProps) {
  const artifacts = prepareAIArtifacts(state, explanations, (artifact) =>
    hasCompleteAIActionFacts(
      artifact.riskId,
      artifact.label,
      artifact.suppliedLevel,
      artifact.explanation,
    ),
  );
  const review = actions?.custom?.requestRiskReview;
  const canReview =
    permissions.actions?.requestRiskReview === true && review !== undefined;
  return (
    <BusinessSurface state={state} title={labels.title ?? "Risk explanations"}>
      <section
        data-view="AIRiskExplanationView"
        data-enterprise-task="risk-explanation-review"
        data-ai-preview="host-supplied-not-authority"
        aria-label={labels.title ?? "Risk explanations"}
        className={resolveAIAppearanceClassName(appearance)}
      >
        <ul
          className={aiSlotsClassName(
            appearance,
            ["content", "input"],
            "grid gap-3",
          )}
        >
          {artifacts.map((artifact) => (
            <li
              key={artifact.id}
              className={aiSlotClassName(
                appearance,
                "item",
                "grid gap-2 rounded-md border p-3",
              )}
            >
              <strong>{artifact.label}</strong>
              <div
                className={aiSlotClassName(appearance, "metadata", "flex")}
              >
                <Badge variant="outline">{artifact.suppliedLevel}</Badge>
              </div>
              <p>{artifact.explanation}</p>
              <p>{labels.disclaimer ?? "Explanation is advisory."}</p>
              <div
                className={aiSlotClassName(appearance, "actions", "flex")}
              >
                {canReview && artifact.status === "ready" ? (
                  <Button
                    type="button"
                    data-action="requestRiskReview"
                    onClick={() =>
                      review({
                        artifactId: artifact.id,
                        riskId: artifact.riskId,
                        suppliedLevel: artifact.suppliedLevel,
                        expectedStatus: artifact.status,
                        expectedRevision: artifact.revision,
                        sourceIds: artifact.provenance.sourceIds,
                      })
                    }
                  >
                    {labels.review ?? "Request review"}
                  </Button>
                ) : null}
              </div>
            </li>
          ))}
        </ul>
      </section>
    </BusinessSurface>
  );
}

export const aiRiskExplanationViewDescriptor =
  defineAIEnhancementDescriptor<AIRiskExplanationViewActions>({
    name: "AIRiskExplanationView",
    description: "Advisory host-supplied risk explanations without decision authority.",
    capabilities: ["risk-explanation", "advisory-status", "review-intent"],
    actions: ["requestRiskReview"],
    requiredInputs: ["explanations"],
    baseComponents: ["Badge", "Button"],
    useWhen: "A supplied risk assessment needs an advisory explanation.",
    avoidWhen: "The explanation would become a risk or approval authority.",
  });
