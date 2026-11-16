import { InsightsBoardView } from "../../operations/InsightsBoardView";
import { analyticsExampleProps, exampleState, type OperationalExampleProps } from "./fixtures";
export function InsightsBoardViewExample({ state = exampleState }: OperationalExampleProps) { return <InsightsBoardView {...analyticsExampleProps} state={state} />; }
