import { knowledgeSuggestionViewDescriptor } from "../descriptors/knowledgeSuggestionViewDescriptor";
import { OperationalQueueView } from "../OperationalQueueView";
import type {
  OperationalActionPayload,
  OperationalQueueAppearance,
  OperationalQueueViewProps,
} from "../types";

export type KnowledgeSuggestionViewAction = "accept" | "reject";
export type KnowledgeSuggestionViewActionPayload =
  OperationalActionPayload<KnowledgeSuggestionViewAction>;
export type KnowledgeSuggestionViewProps =
  OperationalQueueViewProps<KnowledgeSuggestionViewAction>;
export type KnowledgeSuggestionViewAppearance = OperationalQueueAppearance;
export { knowledgeSuggestionViewDescriptor };

export function KnowledgeSuggestionView(props: KnowledgeSuggestionViewProps) {
  return (
    <OperationalQueueView
      descriptor={knowledgeSuggestionViewDescriptor}
      props={props}
    />
  );
}
