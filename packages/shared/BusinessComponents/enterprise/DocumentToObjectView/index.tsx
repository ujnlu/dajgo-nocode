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

export interface ProposedObjectField {
  readonly name: string;
  readonly type: "text" | "number" | "boolean" | "date";
  readonly required: boolean;
}
export interface DocumentObjectArtifact extends AISuppliedArtifact {
  readonly documentId: string;
  readonly objectName: string;
  readonly fields: readonly ProposedObjectField[];
}
export interface DocumentToObjectViewActions {
  readonly applyObject: {
    readonly artifactId: string;
    readonly documentId: string;
    readonly objectName: string;
    readonly fields: readonly ProposedObjectField[];
    readonly expectedSchemaRevision: string;
    readonly expectedArtifactStatus: DocumentObjectArtifact["status"];
    readonly expectedArtifactRevision: string;
    readonly sourceIds: readonly string[];
  };
}
export interface DocumentToObjectViewProps
  extends AIEnhancementBaseProps<DocumentToObjectViewActions> {
  readonly schemaRevision: string;
  readonly proposals: readonly DocumentObjectArtifact[];
}

export function DocumentToObjectView({
  schemaRevision,
  proposals,
  state,
  labels,
  permissions,
  actions,
  appearance,
}: DocumentToObjectViewProps) {
  const artifacts = prepareAIArtifacts(
    state,
    proposals,
    (artifact) =>
      hasCompleteAIActionFacts(artifact.documentId, artifact.objectName) &&
      hasCompleteAIActionList(
        artifact.fields,
        (field) =>
          hasCompleteAIActionRecord(field, ["name", "type", "required"]) &&
          (field.type === "text" ||
            field.type === "number" ||
            field.type === "boolean" ||
            field.type === "date"),
      ),
  );
  const apply = actions?.custom?.applyObject;
  const canApply =
    hasCompleteAIActionFacts(schemaRevision) &&
    permissions.actions?.applyObject === true && apply !== undefined;
  return (
    <BusinessSurface state={state} title={labels.title ?? "Object schema previews"}>
      <section
        data-view="DocumentToObjectView"
        data-enterprise-task="document-object-preview"
        data-ai-preview="host-supplied"
        aria-label={labels.title ?? "Object schema previews"}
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
            <h3>{artifact.objectName}</h3>
            <ul>
              {artifact.fields.map((field) => (
                <li key={field.name}>
                  {field.name} · {field.type}
                  {field.required ? " · required" : ""}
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
                  data-action="applyObject"
                  onClick={() =>
                    apply({
                      artifactId: artifact.id,
                      documentId: artifact.documentId,
                      objectName: artifact.objectName,
                      fields: artifact.fields,
                      expectedSchemaRevision: schemaRevision,
                      expectedArtifactStatus: artifact.status,
                      expectedArtifactRevision: artifact.revision,
                      sourceIds: artifact.provenance.sourceIds,
                    })
                  }
                >
                  {labels.apply ?? "Apply object"}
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

export const documentToObjectViewDescriptor =
  defineAIEnhancementDescriptor<DocumentToObjectViewActions>({
    name: "DocumentToObjectView",
    description: "Supplied document-to-object schema previews with explicit application.",
    capabilities: ["object-schema-preview", "field-inventory", "apply-intent"],
    actions: ["applyObject"],
    requiredInputs: ["schemaRevision", "proposals"],
    baseComponents: ["Badge", "Button"],
    useWhen: "A host supplies a schema proposal from a known document.",
    avoidWhen: "The component would parse documents or mutate schema.",
  });
