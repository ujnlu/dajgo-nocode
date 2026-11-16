import { GoalTreeView } from "../../operations/GoalTreeView";
import { exampleState, graphExampleProps, type OperationalExampleProps } from "./fixtures";
export function GoalTreeViewExample({ state = exampleState }: OperationalExampleProps) { return <GoalTreeView {...graphExampleProps} state={state} />; }
