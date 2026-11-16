import { ExperimentBoardView } from "../../operations/ExperimentBoardView";
import { analyticsExampleProps, exampleState, type OperationalExampleProps } from "./fixtures";
export function ExperimentBoardViewExample({ state = exampleState }: OperationalExampleProps) { return <ExperimentBoardView {...analyticsExampleProps} state={state} />; }
