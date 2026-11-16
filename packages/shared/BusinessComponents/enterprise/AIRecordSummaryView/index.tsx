import { Badge } from "@/components/ui/badge";
import { Button } from "@/components/ui/button";
import { Card, CardContent } from "@/components/ui/card";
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

export interface RecordSummaryArtifact extends AISuppliedArtifact {
  readonly recordId: string;
  readonly summary: string;
}
export interface AIRecordSummaryViewActions {
  readonly acceptSummary: {
    readonly artifactId: string;
    readonly recordId: string;
    readonly expectedStatus: RecordSummaryArtifact["status"];
    readonly expectedRevision: string;
    readonly sourceIds: readonly string[];
  };
}
export interface AIRecordSummaryViewProps
  extends AIEnhancementBaseProps<AIRecordSummaryViewActions> {
  readonly summaries: readonly RecordSummaryArtifact[];
}

export function AIRecordSummaryView({
  summaries,
  state,
  labels,
  permissions,
  actions,
  appearance,
}: AIRecordSummaryViewProps) {
  const artifacts = prepareAIArtifacts(state, summaries, (artifact) =>
    hasCompleteAIActionFacts(artifact.recordId, artifact.summary),
  );
  const accept = actions?.custom?.acceptSummary;
  const canAccept =
    permissions.actions?.acceptSummary === true && accept !== undefined;
  return (
    <BusinessSurface state={state} title={labels.title ?? "Record summaries"}>
      <section
        data-view="AIRecordSummaryView"
        data-enterprise-task="record-summary-preview"
        data-ai-preview="host-supplied"
        aria-label={labels.title ?? "Record summaries"}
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
              className={aiSlotClassName(appearance, "item", "grid gap-3")}
            >
              <Card>
                <CardContent className="grid gap-3">
                  <p>{artifact.summary}</p>
                  <div
                    className={aiSlotClassName(
                      appearance,
                      "metadata",
                      "flex gap-2",
                    )}
                  >
                    <Badge variant="outline">{artifact.status}</Badge>
                    <span>{artifact.confidence}</span>
                  </div>
                  <div
                    className={aiSlotClassName(
                      appearance,
                      "actions",
                      "flex gap-2",
                    )}
                  >
                    {canAccept && artifact.status === "ready" ? (
                      <Button
                        type="button"
                        data-action="acceptSummary"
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
                        {labels.accept ?? "Accept summary"}
                      </Button>
                    ) : null}
                  </div>
                </CardContent>
              </Card>
            </li>
          ))}
        </ul>
      </section>
    </BusinessSurface>
  );
}

export const aiRecordSummaryViewDescriptor =
  defineAIEnhancementDescriptor<AIRecordSummaryViewActions>({
    name: "AIRecordSummaryView",
    description: "Host-supplied record summary previews with explicit acceptance.",
    capabilities: ["record-summary", "provenance", "accept-intent"],
    actions: ["acceptSummary"],
    requiredInputs: ["summaries"],
    baseComponents: ["Card", "Badge", "Button"],
    useWhen: "A supplied summary needs review before host acceptance.",
    avoidWhen: "The component would generate or persist summary facts.",
  });
