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

export interface ProposedRecordField {
  readonly field: string;
  readonly value: BusinessValue;
}
export interface ConversationRecordArtifact extends AISuppliedArtifact {
  readonly conversationId: string;
  readonly targetObjectId: string;
  readonly fields: readonly ProposedRecordField[];
}
export interface ConversationToRecordViewActions {
  readonly applyConversion: {
    readonly artifactId: string;
    readonly conversationId: string;
    readonly targetObjectId: string;
    readonly fields: readonly ProposedRecordField[];
    readonly expectedObjectRevision: string;
    readonly expectedArtifactStatus: ConversationRecordArtifact["status"];
    readonly expectedArtifactRevision: string;
    readonly sourceIds: readonly string[];
  };
}
export interface ConversationToRecordViewProps
  extends AIEnhancementBaseProps<ConversationToRecordViewActions> {
  readonly objectRevision: string;
  readonly proposals: readonly ConversationRecordArtifact[];
}

export function ConversationToRecordView({
  objectRevision,
  proposals,
  state,
  labels,
  permissions,
  actions,
  appearance,
}: ConversationToRecordViewProps) {
  const artifacts = prepareAIArtifacts(
    state,
    proposals,
    (artifact) =>
      hasCompleteAIActionFacts(
        artifact.conversationId,
        artifact.targetObjectId,
      ) &&
      hasCompleteAIActionList(artifact.fields, (field) =>
        hasCompleteAIActionRecord(field, ["field", "value"]),
      ),
  );
  const apply = actions?.custom?.applyConversion;
  const canApply =
    hasCompleteAIActionFacts(objectRevision) &&
    permissions.actions?.applyConversion === true && apply !== undefined;
  return (
    <BusinessSurface state={state} title={labels.title ?? "Conversation conversion"}>
      <section
        data-view="ConversationToRecordView"
        data-enterprise-task="conversation-record-preview"
        data-ai-preview="host-supplied"
        aria-label={labels.title ?? "Conversation conversion"}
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
            <dl>
              {artifact.fields.map((field) => (
                <div key={field.field} className="grid grid-cols-2 gap-2">
                  <dt>{field.field}</dt>
                  <dd>{typeof field.value === "object" ? "Structured value" : String(field.value)}</dd>
                </div>
              ))}
            </dl>
            <div className={aiSlotClassName(appearance, "metadata", "flex")}>
              <Badge variant="outline">{artifact.confidence}</Badge>
            </div>
            <div className={aiSlotClassName(appearance, "actions", "flex")}>
              {canApply && artifact.status === "ready" ? (
                <Button
                  type="button"
                  data-action="applyConversion"
                  onClick={() =>
                    apply({
                      artifactId: artifact.id,
                      conversationId: artifact.conversationId,
                      targetObjectId: artifact.targetObjectId,
                      fields: artifact.fields,
                      expectedObjectRevision: objectRevision,
                      expectedArtifactStatus: artifact.status,
                      expectedArtifactRevision: artifact.revision,
                      sourceIds: artifact.provenance.sourceIds,
                    })
                  }
                >
                  {labels.apply ?? "Create record"}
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

export const conversationToRecordViewDescriptor =
  defineAIEnhancementDescriptor<ConversationToRecordViewActions>({
    name: "ConversationToRecordView",
    description: "Supplied conversation-to-record field previews with explicit conversion.",
    capabilities: ["conversation-conversion", "field-preview", "apply-intent"],
    actions: ["applyConversion"],
    requiredInputs: ["objectRevision", "proposals"],
    baseComponents: ["Badge", "Button"],
    useWhen: "A host supplies a record proposal derived from a known conversation.",
    avoidWhen: "The view would inspect conversations or create records itself.",
  });
