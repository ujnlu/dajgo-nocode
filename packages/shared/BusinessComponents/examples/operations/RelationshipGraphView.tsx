import { RelationshipGraphView } from "../../operations/RelationshipGraphView";
import { exampleState, graphExampleProps, type OperationalExampleProps } from "./fixtures";
export function RelationshipGraphViewExample({ state = exampleState }: OperationalExampleProps) { return <RelationshipGraphView {...graphExampleProps} state={state} />; }
