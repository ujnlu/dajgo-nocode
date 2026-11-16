import { OpportunityStageView } from "../../operations/OpportunityStageView";
import { exampleState, graphExampleProps, type OperationalExampleProps } from "./fixtures";
export function OpportunityStageViewExample({ state = exampleState }: OperationalExampleProps) { return <OpportunityStageView {...graphExampleProps} state={state} />; }
