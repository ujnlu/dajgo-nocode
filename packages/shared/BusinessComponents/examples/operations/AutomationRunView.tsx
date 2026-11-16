import { AutomationRunView } from "../../operations/AutomationRunView";
import { exampleState, type OperationalExampleProps, timelineExampleProps } from "./fixtures";
export function AutomationRunViewExample({ state = exampleState }: OperationalExampleProps) {
  return <AutomationRunView {...timelineExampleProps} state={state} />;
}
