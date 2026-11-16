import { Badge } from "@/components/ui/badge";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { BusinessSurface } from "../../shared";
import {
  type AIEnhancementBaseProps,
  type AISuppliedArtifact,
  aiSlotClassName,
  defineAIEnhancementDescriptor,
  hasCompleteAIActionFacts,
  prepareAIArtifacts,
  resolveAIAppearanceClassName,
} from "../shared/aiModels";

export interface FilterProposalArtifact extends AISuppliedArtifact {
  readonly expression: string;
}
export interface NaturalLanguageFilterViewActions {
  readonly requestProposal: {
    readonly requestId: string;
    readonly scopeId: string;
    readonly input: string;
    readonly expectedScopeRevision: string;
  };
  readonly applyFilter: {
    readonly proposalId: string;
    readonly expression: string;
    readonly expectedStatus: FilterProposalArtifact["status"];
    readonly expectedRevision: string;
    readonly sourceIds: readonly string[];
  };
}
export interface NaturalLanguageFilterViewProps
  extends AIEnhancementBaseProps<NaturalLanguageFilterViewActions> {
  readonly requestId: string;
  readonly scopeId: string;
  readonly scopeRevision: string;
  readonly value: string;
  readonly onValueChange?: (value: string) => void;
  readonly proposals: readonly FilterProposalArtifact[];
}

export function NaturalLanguageFilterView({
  requestId,
  scopeId,
  scopeRevision,
  value,
  onValueChange,
  proposals,
  state,
  labels,
  permissions,
  actions,
  appearance,
}: NaturalLanguageFilterViewProps) {
  const artifacts = prepareAIArtifacts(state, proposals, (artifact) =>
    hasCompleteAIActionFacts(artifact.expression),
  );
  const request = actions?.custom?.requestProposal;
  const apply = actions?.custom?.applyFilter;
  const canRequest =
    value.trim().length > 0 &&
    hasCompleteAIActionFacts(requestId, scopeId, scopeRevision) &&
    permissions.actions?.requestProposal === true &&
    request !== undefined;
  const canApply =
    permissions.actions?.applyFilter === true && apply !== undefined;
  return (
    <BusinessSurface state={state} title={labels.title ?? "Filter proposal"}>
      <section
        data-view="NaturalLanguageFilterView"
        data-enterprise-task="filter-proposal"
        data-ai-preview="host-supplied"
        aria-label={labels.title ?? "Filter proposal"}
        className={resolveAIAppearanceClassName(appearance)}
      >
        <div className={aiSlotClassName(appearance, "input", "flex gap-2")}>
          <Input
            aria-label={labels.filter ?? "Filter request"}
            value={value}
            onChange={(event) => onValueChange?.(event.currentTarget.value)}
          />
          {canRequest ? (
            <Button
              type="button"
              data-action="requestProposal"
              onClick={() =>
                request({
                  requestId,
                  scopeId,
                  input: value,
                  expectedScopeRevision: scopeRevision,
                })
              }
            >
              {labels.preview ?? "Preview"}
            </Button>
          ) : null}
        </div>
        <ul className={aiSlotClassName(appearance, "content", "grid gap-3")}>
          {artifacts.map((artifact) => (
            <li
              key={artifact.id}
              className={aiSlotClassName(
                appearance,
                "item",
                "grid gap-2 rounded-md border p-3",
              )}
            >
              <code>{artifact.expression}</code>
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
                    data-action="applyFilter"
                    onClick={() =>
                      apply({
                        proposalId: artifact.id,
                        expression: artifact.expression,
                        expectedStatus: artifact.status,
                        expectedRevision: artifact.revision,
                        sourceIds: artifact.provenance.sourceIds,
                      })
                    }
                  >
                    {labels.apply ?? "Apply filter"}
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

export const naturalLanguageFilterViewDescriptor =
  defineAIEnhancementDescriptor<NaturalLanguageFilterViewActions>({
    name: "NaturalLanguageFilterView",
    description: "Controlled language input that requests and previews filter proposals.",
    capabilities: ["filter-proposal", "controlled-input", "explicit-apply"],
    actions: ["requestProposal", "applyFilter"],
    requiredInputs: [
      "requestId",
      "scopeId",
      "scopeRevision",
      "value",
      "proposals",
    ],
    baseComponents: ["Input", "Badge", "Button"],
    useWhen: "A host can translate language into a reviewable filter proposal.",
    avoidWhen: "The view would execute a query or widen record scope.",
  });
