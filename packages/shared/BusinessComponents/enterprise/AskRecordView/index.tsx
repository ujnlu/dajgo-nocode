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

export interface RecordAnswerArtifact extends AISuppliedArtifact {
  readonly recordId: string;
  readonly question: string;
  readonly answer: string;
}
export interface AskRecordViewActions {
  readonly submitQuestion: {
    readonly requestId: string;
    readonly recordId: string;
    readonly question: string;
    readonly expectedRecordRevision: string;
  };
  readonly cancelQuestion: {
    readonly requestId: string;
    readonly expectedStatus: string;
  };
}
export interface AskRecordViewProps
  extends AIEnhancementBaseProps<AskRecordViewActions> {
  readonly recordId: string;
  readonly recordRevision: string;
  readonly requestId: string;
  readonly requestStatus: string;
  readonly value: string;
  readonly onValueChange?: (value: string) => void;
  readonly answers: readonly RecordAnswerArtifact[];
}

export function AskRecordView({
  recordId,
  recordRevision,
  requestId,
  requestStatus,
  value,
  onValueChange,
  answers,
  state,
  labels,
  permissions,
  actions,
  appearance,
}: AskRecordViewProps) {
  const artifacts = prepareAIArtifacts(state, answers, (artifact) =>
    hasCompleteAIActionFacts(
      artifact.recordId,
      artifact.question,
      artifact.answer,
    ),
  );
  const submit = actions?.custom?.submitQuestion;
  const cancel = actions?.custom?.cancelQuestion;
  const canSubmit =
    value.trim().length > 0 &&
    hasCompleteAIActionFacts(requestId, recordId, recordRevision) &&
    permissions.actions?.submitQuestion === true &&
    submit !== undefined;
  const canCancel =
    hasCompleteAIActionFacts(requestId, requestStatus) &&
    permissions.actions?.cancelQuestion === true && cancel !== undefined;
  return (
    <BusinessSurface state={state} title={labels.title ?? "Ask about record"}>
      <section
        data-view="AskRecordView"
        data-enterprise-task="record-question"
        data-ai-preview="host-supplied"
        aria-label={labels.title ?? "Ask about record"}
        className={resolveAIAppearanceClassName(appearance)}
      >
        <form
          className={aiSlotClassName(appearance, "input", "flex gap-2")}
          onSubmit={(event) => {
            event.preventDefault();
            if (canSubmit) {
              submit({
                requestId,
                recordId,
                question: value,
                expectedRecordRevision: recordRevision,
              });
            }
          }}
        >
          <Input
            aria-label={labels.question ?? "Question"}
            value={value}
            onChange={(event) => onValueChange?.(event.currentTarget.value)}
          />
          <div
            className={aiSlotClassName(appearance, "actions", "flex gap-2")}
          >
            {canSubmit ? (
              <Button type="submit" data-action="submitQuestion">
                {labels.submit ?? "Ask"}
              </Button>
            ) : null}
            {canCancel ? (
              <Button
                type="button"
                variant="outline"
                data-action="cancelQuestion"
                onClick={() =>
                  cancel({ requestId, expectedStatus: requestStatus })
                }
              >
                {labels.cancel ?? "Cancel"}
              </Button>
            ) : null}
          </div>
        </form>
        <ol className={aiSlotClassName(appearance, "content", "grid gap-3")}>
          {artifacts.map((artifact) => (
            <li
              key={artifact.id}
              className={aiSlotClassName(appearance, "item", "grid gap-1")}
            >
              <strong>{artifact.question}</strong>
              <p>{artifact.answer}</p>
              <div
                className={aiSlotClassName(appearance, "metadata", "flex")}
              >
                <Badge variant="outline">{artifact.confidence}</Badge>
              </div>
            </li>
          ))}
        </ol>
      </section>
    </BusinessSurface>
  );
}

export const askRecordViewDescriptor =
  defineAIEnhancementDescriptor<AskRecordViewActions>({
    name: "AskRecordView",
    description: "Controlled record questions with host-supplied answer previews.",
    capabilities: ["record-question", "controlled-input", "answer-preview"],
    actions: ["submitQuestion", "cancelQuestion"],
    requiredInputs: [
      "recordId",
      "recordRevision",
      "requestId",
      "requestStatus",
      "value",
      "answers",
    ],
    baseComponents: ["Input", "Button", "Badge"],
    useWhen: "A user asks a bounded question about a known record.",
    avoidWhen: "The component would query data or create its own answer.",
  });
