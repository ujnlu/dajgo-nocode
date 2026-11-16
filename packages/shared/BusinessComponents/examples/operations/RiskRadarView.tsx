import { RiskRadarView } from "../../operations/RiskRadarView";
import { analyticsExampleProps, exampleState, type OperationalExampleProps } from "./fixtures";
export function RiskRadarViewExample({ state = exampleState }: OperationalExampleProps) { return <RiskRadarView {...analyticsExampleProps} state={state} />; }
