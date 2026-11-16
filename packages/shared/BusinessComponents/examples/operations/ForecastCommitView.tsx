import { ForecastCommitView } from "../../operations/ForecastCommitView";
import { exampleState, type OperationalExampleProps, queueExampleProps } from "./fixtures";
export function ForecastCommitViewExample({ state = exampleState }: OperationalExampleProps) {
  return <ForecastCommitView {...queueExampleProps} state={state} />;
}
