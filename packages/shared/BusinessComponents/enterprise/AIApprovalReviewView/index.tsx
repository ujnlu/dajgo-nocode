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

export interface ApprovalReviewArtifact extends AISuppliedArtifact {
  readonly approvalId: string;
  readonly recommendation: "approve" | "reject" | "manual-review";
  readonly explanation: string;
  readonly expectedApprovalStatus: string;
  readonly expectedApprovalRevision: string;
}
export interface AIApprovalReviewViewActions {
  readonly acceptRecommendation: {
    readonly artifactId: string;
    readonly approvalId: string;
    readonly recommendation: ApprovalReviewArtifact["recommendation"];
    readonly expectedApprovalStatus: string;
    readonly expectedApprovalRevision: string;
    readonly expectedArtifactStatus: ApprovalReviewArtifact["status"];
    readonly expectedArtifactRevision: string;
    readonly sourceIds: readonly string[];
  };
}
export interface AIApprovalReviewViewProps
  extends AIEnhancementBaseProps<AIApprovalReviewViewActions> {
  readonly reviews: readonly ApprovalReviewArtifact[];
}

export function AIApprovalReviewView({
  reviews,
  state,
  labels,
  permissions,
  actions,
  appearance,
}: AIApprovalReviewViewProps) {
  const artifacts = prepareAIArtifacts(
    state,
    reviews,
    (artifact) =>
      (artifact.recommendation === "approve" ||
        artifact.recommendation === "reject" ||
        artifact.recommendation === "manual-review") &&
      hasCompleteAIActionFacts(
        artifact.approvalId,
        artifact.explanation,
        artifact.expectedApprovalStatus,
        artifact.expectedApprovalRevision,
      ),
  );
  const accept = actions?.custom?.acceptRecommendation;
  const canAccept =
    permissions.actions?.acceptRecommendation === true && accept !== undefined;
  return (
    <BusinessSurface state={state} title={labels.title ?? "Approval review"}>
      <section
        data-view="AIApprovalReviewView"
        data-enterprise-task="approval-recommendation-preview"
        data-ai-preview="host-supplied-not-authority"
        aria-label={labels.title ?? "Approval review"}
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
            <div className={aiSlotClassName(appearance, "metadata", "flex")}>
              <Badge variant="outline">{artifact.recommendation}</Badge>
            </div>
            <p>{artifact.explanation}</p>
            <p>
              {labels.disclaimer ??
                "Recommendation requires host approval authority."}
            </p>
            <div className={aiSlotClassName(appearance, "actions", "flex")}>
              {canAccept && artifact.status === "ready" ? (
                <Button
                  type="button"
                  data-action="acceptRecommendation"
                  onClick={() =>
                    accept({
                      artifactId: artifact.id,
                      approvalId: artifact.approvalId,
                      recommendation: artifact.recommendation,
                      expectedApprovalStatus: artifact.expectedApprovalStatus,
                      expectedApprovalRevision:
                        artifact.expectedApprovalRevision,
                      expectedArtifactStatus: artifact.status,
                      expectedArtifactRevision: artifact.revision,
                      sourceIds: artifact.provenance.sourceIds,
                    })
                  }
                >
                  {labels.accept ?? "Accept recommendation"}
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

export const aiApprovalReviewViewDescriptor =
  defineAIEnhancementDescriptor<AIApprovalReviewViewActions>({
    name: "AIApprovalReviewView",
    description: "Advisory approval recommendations with explicit host acceptance.",
    capabilities: ["approval-review", "advisory-recommendation", "accept-intent"],
    actions: ["acceptRecommendation"],
    requiredInputs: ["reviews"],
    baseComponents: ["Badge", "Button"],
    useWhen: "A supplied recommendation needs review before an authorized decision.",
    avoidWhen: "The component would approve, reject, or infer authority itself.",
  });
