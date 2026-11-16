import { SLAMonitorView } from "../../operations/SLAMonitorView";
import { analyticsExampleProps, exampleState, type OperationalExampleProps } from "./fixtures";
export function SLAMonitorViewExample({ state = exampleState }: OperationalExampleProps) { return <SLAMonitorView {...analyticsExampleProps} state={state} />; }
