import { Badge } from "@/components/ui/badge";
import { Button } from "@/components/ui/button";
import { Textarea } from "@/components/ui/textarea";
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

export interface MessageSuggestionArtifact extends AISuppliedArtifact {
  readonly text: string;
}
export interface MessageComposerViewActions {
  readonly submitMessage: {
    readonly draftId: string;
    readonly contextId: string;
    readonly content: string;
    readonly expectedRevision: string;
  };
  readonly cancelMessage: {
    readonly draftId: string;
    readonly expectedRevision: string;
  };
}
export interface MessageComposerViewProps
  extends AIEnhancementBaseProps<MessageComposerViewActions> {
  readonly draftId: string;
  readonly contextId: string;
  readonly draftRevision: string;
  readonly value: string;
  readonly onValueChange?: (value: string) => void;
  readonly suggestions: readonly MessageSuggestionArtifact[];
}

export function MessageComposerView({
  draftId,
  contextId,
  draftRevision,
  value,
  onValueChange,
  suggestions,
  state,
  labels,
  permissions,
  actions,
  appearance,
}: MessageComposerViewProps) {
  const artifacts = prepareAIArtifacts(state, suggestions, (artifact) =>
    hasCompleteAIActionFacts(artifact.text),
  );
  const submit = actions?.custom?.submitMessage;
  const cancel = actions?.custom?.cancelMessage;
  const canSubmit =
    value.trim().length > 0 &&
    hasCompleteAIActionFacts(draftId, contextId, draftRevision) &&
    permissions.actions?.submitMessage === true &&
    submit !== undefined;
  const canCancel =
    hasCompleteAIActionFacts(draftId, draftRevision) &&
    permissions.actions?.cancelMessage === true && cancel !== undefined;
  return (
    <BusinessSurface state={state} title={labels.title ?? "Message composer"}>
      <section
        data-view="MessageComposerView"
        data-enterprise-task="message-compose-preview"
        data-ai-preview="host-supplied"
        aria-label={labels.title ?? "Message composer"}
        className={resolveAIAppearanceClassName(appearance)}
      >
        <div className={aiSlotClassName(appearance, "content", "grid gap-2")}>
          {artifacts.map((artifact) => (
            <blockquote
              key={artifact.id}
              className={aiSlotClassName(
                appearance,
                "item",
                "rounded-md border p-3",
              )}
            >
              <p>{artifact.text}</p>
              <div
                className={aiSlotClassName(appearance, "metadata", "flex")}
              >
                <Badge variant="outline">{artifact.confidence}</Badge>
              </div>
            </blockquote>
          ))}
        </div>
        <form
          className={aiSlotClassName(appearance, "input", "grid gap-2")}
          onSubmit={(event) => {
            event.preventDefault();
            if (canSubmit) {
              submit({
                draftId,
                contextId,
                content: value,
                expectedRevision: draftRevision,
              });
            }
          }}
        >
          <Textarea
            aria-label={labels.message ?? "Message"}
            value={value}
            onChange={(event) => onValueChange?.(event.currentTarget.value)}
          />
          <div className={aiSlotClassName(appearance, "actions", "flex gap-2")}>
            {canSubmit ? (
              <Button type="submit" data-action="submitMessage">
                {labels.submit ?? "Send"}
              </Button>
            ) : null}
            {canCancel ? (
              <Button
                type="button"
                variant="outline"
                data-action="cancelMessage"
                onClick={() =>
                  cancel({ draftId, expectedRevision: draftRevision })
                }
              >
                {labels.cancel ?? "Cancel"}
              </Button>
            ) : null}
          </div>
        </form>
      </section>
    </BusinessSurface>
  );
}

export const messageComposerViewDescriptor =
  defineAIEnhancementDescriptor<MessageComposerViewActions>({
    name: "MessageComposerView",
    description: "Controlled message composition with supplied suggestion previews.",
    capabilities: ["message-compose", "controlled-input", "submit-cancel"],
    actions: ["submitMessage", "cancelMessage"],
    requiredInputs: [
      "draftId",
      "contextId",
      "draftRevision",
      "value",
      "suggestions",
    ],
    baseComponents: ["Textarea", "Badge", "Button"],
    useWhen: "A host owns message delivery and may supply draft suggestions.",
    avoidWhen: "The component would send or generate content independently.",
  });
