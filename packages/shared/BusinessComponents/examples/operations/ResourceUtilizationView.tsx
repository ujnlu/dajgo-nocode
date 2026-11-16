import { ResourceUtilizationView } from "../../operations/ResourceUtilizationView";
import { analyticsExampleProps, exampleState, type OperationalExampleProps } from "./fixtures";
export function ResourceUtilizationViewExample({ state = exampleState }: OperationalExampleProps) { return <ResourceUtilizationView {...analyticsExampleProps} state={state} />; }
