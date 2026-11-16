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

export interface SuggestedFieldChange {
  readonly field: string;
  readonly value: BusinessValue;
}
export interface FormFillArtifact extends AISuppliedArtifact {
  readonly formId: string;
  readonly changes: readonly SuggestedFieldChange[];
}
export interface SmartFormFillViewActions {
  readonly applyFill: {
    readonly artifactId: string;
    readonly formId: string;
    readonly changes: readonly SuggestedFieldChange[];
    readonly expectedFormRevision: string;
    readonly expectedArtifactStatus: FormFillArtifact["status"];
    readonly expectedArtifactRevision: string;
    readonly sourceIds: readonly string[];
  };
}
export interface SmartFormFillViewProps
  extends AIEnhancementBaseProps<SmartFormFillViewActions> {
  readonly formRevision: string;
  readonly proposals: readonly FormFillArtifact[];
}

export function SmartFormFillView({
  formRevision,
  proposals,
  state,
  labels,
  permissions,
  actions,
  appearance,
}: SmartFormFillViewProps) {
  const artifacts = prepareAIArtifacts(
    state,
    proposals,
    (artifact) =>
      hasCompleteAIActionFacts(artifact.formId) &&
      hasCompleteAIActionList(artifact.changes, (change) =>
        hasCompleteAIActionRecord(change, ["field", "value"]),
      ),
  );
  const apply = actions?.custom?.applyFill;
  const canApply =
    hasCompleteAIActionFacts(formRevision) &&
    permissions.actions?.applyFill === true && apply !== undefined;
  return (
    <BusinessSurface state={state} title={labels.title ?? "Suggested form fill"}>
      <section
        data-view="SmartFormFillView"
        data-enterprise-task="form-fill-preview"
        data-ai-preview="host-supplied"
        aria-label={labels.title ?? "Suggested form fill"}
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
                "grid gap-3 rounded-md border p-3",
              )}
            >
              <dl>
                {artifact.changes.map((change) => (
                  <div key={change.field} className="grid grid-cols-2 gap-2">
                    <dt>{change.field}</dt>
                    <dd>
                      {typeof change.value === "object"
                        ? JSON.stringify(change.value)
                        : String(change.value)}
                    </dd>
                  </div>
                ))}
              </dl>
              <div
                className={aiSlotClassName(appearance, "metadata", "flex")}
              >
                <Badge variant="outline">{artifact.confidence}</Badge>
              </div>
              <div
                className={aiSlotClassName(appearance, "actions", "flex")}
              >
                {canApply && artifact.status === "ready" ? (
                  <Button
                    type="button"
                    data-action="applyFill"
                    onClick={() =>
                      apply({
                        artifactId: artifact.id,
                        formId: artifact.formId,
                        changes: artifact.changes,
                        expectedFormRevision: formRevision,
                        expectedArtifactStatus: artifact.status,
                        expectedArtifactRevision: artifact.revision,
                        sourceIds: artifact.provenance.sourceIds,
                      })
                    }
                  >
                    {labels.apply ?? "Apply fill"}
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

export const smartFormFillViewDescriptor =
  defineAIEnhancementDescriptor<SmartFormFillViewActions>({
    name: "SmartFormFillView",
    description: "Host-supplied field change previews with explicit form application.",
    capabilities: ["field-change-preview", "form-revision", "apply-intent"],
    actions: ["applyFill"],
    requiredInputs: ["formRevision", "proposals"],
    baseComponents: ["Badge", "Button"],
    useWhen: "Suggested changes require review before a host applies them.",
    avoidWhen: "The component would infer or persist form values.",
  });
