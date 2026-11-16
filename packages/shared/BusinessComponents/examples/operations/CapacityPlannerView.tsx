import { CapacityPlannerView } from "../../operations/CapacityPlannerView";
import { exampleState, type OperationalExampleProps, scheduleExampleProps } from "./fixtures";
export function CapacityPlannerViewExample({ state = exampleState }: OperationalExampleProps) { return <CapacityPlannerView {...scheduleExampleProps} state={state} />; }
