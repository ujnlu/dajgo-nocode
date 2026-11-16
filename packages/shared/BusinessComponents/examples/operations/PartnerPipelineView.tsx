import { PartnerPipelineView } from "../../operations/PartnerPipelineView";
import { exampleState, graphExampleProps, type OperationalExampleProps } from "./fixtures";
export function PartnerPipelineViewExample({ state = exampleState }: OperationalExampleProps) { return <PartnerPipelineView {...graphExampleProps} state={state} />; }
