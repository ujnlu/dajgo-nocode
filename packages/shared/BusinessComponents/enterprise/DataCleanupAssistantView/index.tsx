import { Badge } from "@/components/ui/badge";
import { Button } from "@/components/ui/button";
import type { BusinessValue } from "../../contracts";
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

export interface CleanupChange {
  readonly recordId: string;
  readonly field: string;
  readonly from: BusinessValue;
  readonly to: BusinessValue;
}
export interface CleanupArtifact extends AISuppliedArtifact {
  readonly changes: readonly CleanupChange[];
  readonly reason: string;
}
export interface DataCleanupAssistantViewActions {
  readonly applyCleanup: {
    readonly artifactId: string;
    readonly changes: readonly CleanupChange[];
    readonly expectedDatasetRevision: string;
    readonly expectedArtifactStatus: CleanupArtifact["status"];
    readonly expectedArtifactRevision: string;
    readonly sourceIds: readonly string[];
  };
}
export interface DataCleanupAssistantViewProps
  extends AIEnhancementBaseProps<DataCleanupAssistantViewActions> {
  readonly datasetRevision: string;
  readonly proposals: readonly CleanupArtifact[];
}

export function DataCleanupAssistantView({
  datasetRevision,
  proposals,
  state,
  labels,
  permissions,
  actions,
  appearance,
}: DataCleanupAssistantViewProps) {
  const artifacts = prepareAIArtifacts(
    state,
    proposals,
    (artifact) =>
      hasCompleteAIActionFacts(artifact.reason) &&
      hasCompleteAIActionList(artifact.changes, (change) =>
        hasCompleteAIActionRecord(change, ["recordId", "field", "from", "to"]),
      ),
  );
  const apply = actions?.custom?.applyCleanup;
  const canApply =
    hasCompleteAIActionFacts(datasetRevision) &&
    permissions.actions?.applyCleanup === true && apply !== undefined;
  return (
    <BusinessSurface state={state} title={labels.title ?? "Cleanup proposals"}>
      <section
        data-view="DataCleanupAssistantView"
        data-enterprise-task="data-cleanup-preview"
        data-ai-preview="host-supplied"
        aria-label={labels.title ?? "Cleanup proposals"}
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
            <p>{artifact.reason}</p>
            <ul>
              {artifact.changes.map((change) => (
                <li key={`${change.recordId}:${change.field}`}>
                  {change.recordId} · {change.field}
                </li>
              ))}
            </ul>
            <div className={aiSlotClassName(appearance, "metadata", "flex")}>
              <Badge variant="outline">{artifact.confidence}</Badge>
            </div>
            <div className={aiSlotClassName(appearance, "actions", "flex")}>
              {canApply && artifact.status === "ready" ? (
                <Button
                  type="button"
                  data-action="applyCleanup"
                  onClick={() =>
                    apply({
                      artifactId: artifact.id,
                      changes: artifact.changes,
                      expectedDatasetRevision: datasetRevision,
                      expectedArtifactStatus: artifact.status,
                      expectedArtifactRevision: artifact.revision,
                      sourceIds: artifact.provenance.sourceIds,
                    })
                  }
                >
                  {labels.apply ?? "Apply cleanup"}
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

export const dataCleanupAssistantViewDescriptor =
  defineAIEnhancementDescriptor<DataCleanupAssistantViewActions>({
    name: "DataCleanupAssistantView",
    description: "Supplied cleanup change sets with explicit dataset application.",
    capabilities: ["cleanup-preview", "field-changes", "apply-intent"],
    actions: ["applyCleanup"],
    requiredInputs: ["datasetRevision", "proposals"],
    baseComponents: ["Badge", "Button"],
    useWhen: "A host supplies a cleanup change set for review.",
    avoidWhen: "The component would mutate or infer source data.",
  });
