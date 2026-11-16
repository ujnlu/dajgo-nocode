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

export interface SimilarRecordArtifact extends AISuppliedArtifact {
  readonly sourceRecordId: string;
  readonly matchedRecordId: string;
  readonly matchedRecordLabel: string;
  readonly reason: string;
}
export interface SimilarRecordsViewActions {
  readonly selectMatch: {
    readonly artifactId: string;
    readonly sourceRecordId: string;
    readonly matchedRecordId: string;
    readonly expectedStatus: SimilarRecordArtifact["status"];
    readonly expectedRevision: string;
    readonly sourceIds: readonly string[];
  };
}
export interface SimilarRecordsViewProps
  extends AIEnhancementBaseProps<SimilarRecordsViewActions> {
  readonly matches: readonly SimilarRecordArtifact[];
}

export function SimilarRecordsView({
  matches,
  state,
  labels,
  permissions,
  actions,
  appearance,
}: SimilarRecordsViewProps) {
  const artifacts = prepareAIArtifacts(state, matches, (artifact) =>
    hasCompleteAIActionFacts(
      artifact.sourceRecordId,
      artifact.matchedRecordId,
      artifact.matchedRecordLabel,
      artifact.reason,
    ),
  );
  const select = actions?.custom?.selectMatch;
  const canSelect =
    permissions.actions?.selectMatch === true && select !== undefined;
  return (
    <BusinessSurface state={state} title={labels.title ?? "Similar records"}>
      <section
        data-view="SimilarRecordsView"
        data-enterprise-task="similar-records"
        data-ai-preview="host-supplied"
        aria-label={labels.title ?? "Similar records"}
        className={resolveAIAppearanceClassName(appearance)}
      >
        <ol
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
              <strong>{artifact.matchedRecordLabel}</strong>
              <p>{artifact.reason}</p>
              <div
                className={aiSlotClassName(appearance, "metadata", "flex")}
              >
                <Badge variant="outline">{artifact.confidence}</Badge>
              </div>
              <div
                className={aiSlotClassName(appearance, "actions", "flex")}
              >
                {canSelect && artifact.status === "ready" ? (
                  <Button
                    type="button"
                    data-action="selectMatch"
                    onClick={() =>
                      select({
                        artifactId: artifact.id,
                        sourceRecordId: artifact.sourceRecordId,
                        matchedRecordId: artifact.matchedRecordId,
                        expectedStatus: artifact.status,
                        expectedRevision: artifact.revision,
                        sourceIds: artifact.provenance.sourceIds,
                      })
                    }
                  >
                    {labels.open ?? "Open match"}
                  </Button>
                ) : null}
              </div>
            </li>
          ))}
        </ol>
      </section>
    </BusinessSurface>
  );
}

export const similarRecordsViewDescriptor =
  defineAIEnhancementDescriptor<SimilarRecordsViewActions>({
    name: "SimilarRecordsView",
    description: "Host-supplied record matches with reasons and provenance.",
    capabilities: ["similar-records", "match-reason", "selection-intent"],
    actions: ["selectMatch"],
    requiredInputs: ["matches"],
    baseComponents: ["Badge", "Button"],
    useWhen: "A host has already supplied bounded record matches.",
    avoidWhen: "The view would search records or expand data scope.",
  });
