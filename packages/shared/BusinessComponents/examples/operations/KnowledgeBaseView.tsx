import { KnowledgeBaseView } from "../../operations/KnowledgeBaseView";
import { compositeExampleProps, exampleState, type OperationalExampleProps } from "./fixtures";
export function KnowledgeBaseViewExample({ state = exampleState }: OperationalExampleProps) { return <KnowledgeBaseView {...compositeExampleProps} state={state} />; }
