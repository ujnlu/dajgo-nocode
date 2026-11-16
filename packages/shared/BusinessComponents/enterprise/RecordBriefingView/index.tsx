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

export interface BriefingArtifact extends AISuppliedArtifact {
  readonly recordId: string;
  readonly title: string;
  readonly highlights: readonly string[];
}
export interface RecordBriefingViewActions {
  readonly acceptBriefing: {
    readonly artifactId: string;
    readonly recordId: string;
    readonly expectedStatus: BriefingArtifact["status"];
    readonly expectedRevision: string;
    readonly sourceIds: readonly string[];
  };
}
export interface RecordBriefingViewProps
  extends AIEnhancementBaseProps<RecordBriefingViewActions> {
  readonly briefings: readonly BriefingArtifact[];
}

export function RecordBriefingView({
  briefings,
  state,
  labels,
  permissions,
  actions,
  appearance,
}: RecordBriefingViewProps) {
  const artifacts = prepareAIArtifacts(state, briefings, (artifact) =>
    hasCompleteAIActionFacts(
      artifact.recordId,
      artifact.title,
      artifact.highlights,
    ),
  );
  const accept = actions?.custom?.acceptBriefing;
  const canAccept =
    permissions.actions?.acceptBriefing === true && accept !== undefined;
  return (
    <BusinessSurface state={state} title={labels.title ?? "Record briefings"}>
      <section
        data-view="RecordBriefingView"
        data-enterprise-task="record-briefing-preview"
        data-ai-preview="host-supplied"
        aria-label={labels.title ?? "Record briefings"}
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
            <ul>
              {artifact.highlights.map((highlight) => (
                <li key={highlight}>{highlight}</li>
              ))}
            </ul>
            <div className={aiSlotClassName(appearance, "metadata", "flex")}>
              <Badge variant="outline">{artifact.confidence}</Badge>
            </div>
            <div className={aiSlotClassName(appearance, "actions", "flex")}>
              {canAccept && artifact.status === "ready" ? (
                <Button
                  type="button"
                  data-action="acceptBriefing"
                  onClick={() =>
                    accept({
                      artifactId: artifact.id,
                      recordId: artifact.recordId,
                      expectedStatus: artifact.status,
                      expectedRevision: artifact.revision,
                      sourceIds: artifact.provenance.sourceIds,
                    })
                  }
                >
                  {labels.accept ?? "Accept briefing"}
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

export const recordBriefingViewDescriptor =
  defineAIEnhancementDescriptor<RecordBriefingViewActions>({
    name: "RecordBriefingView",
    description: "Host-supplied record briefing previews with explicit acceptance.",
    capabilities: ["record-briefing", "highlight-list", "accept-intent"],
    actions: ["acceptBriefing"],
    requiredInputs: ["briefings"],
    baseComponents: ["Badge", "Button"],
    useWhen: "A supplied record briefing needs review.",
    avoidWhen: "The component would generate or persist highlights.",
  });
