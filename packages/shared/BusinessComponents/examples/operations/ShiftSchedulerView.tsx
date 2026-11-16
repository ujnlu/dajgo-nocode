import { ShiftSchedulerView } from "../../operations/ShiftSchedulerView";
import { exampleState, type OperationalExampleProps, scheduleExampleProps } from "./fixtures";
export function ShiftSchedulerViewExample({ state = exampleState }: OperationalExampleProps) { return <ShiftSchedulerView {...scheduleExampleProps} state={state} />; }
