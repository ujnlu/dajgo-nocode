import { ScenarioPlannerView } from "../../operations/ScenarioPlannerView";
import { analyticsExampleProps, exampleState, type OperationalExampleProps } from "./fixtures";
export function ScenarioPlannerViewExample({ state = exampleState }: OperationalExampleProps) { return <ScenarioPlannerView {...analyticsExampleProps} state={state} />; }
