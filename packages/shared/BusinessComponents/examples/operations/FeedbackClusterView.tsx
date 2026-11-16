import { FeedbackClusterView } from "../../operations/FeedbackClusterView";
import { analyticsExampleProps, exampleState, type OperationalExampleProps } from "./fixtures";
export function FeedbackClusterViewExample({ state = exampleState }: OperationalExampleProps) { return <FeedbackClusterView {...analyticsExampleProps} state={state} />; }
