import { KnowledgeSuggestionView } from "../../operations/KnowledgeSuggestionView";
import { exampleState, type OperationalExampleProps, queueExampleProps } from "./fixtures";
export function KnowledgeSuggestionViewExample({ state = exampleState }: OperationalExampleProps) {
  return <KnowledgeSuggestionView {...queueExampleProps} state={state} />;
}
