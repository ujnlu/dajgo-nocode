import { TaskTriageView } from "../../operations/TaskTriageView";
import { exampleState, type OperationalExampleProps, queueExampleProps } from "./fixtures";
export function TaskTriageViewExample({ state = exampleState }: OperationalExampleProps) {
  return <TaskTriageView {...queueExampleProps} state={state} />;
}
