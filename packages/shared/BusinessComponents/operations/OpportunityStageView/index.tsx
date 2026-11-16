import { opportunityStageViewDescriptor } from "../descriptors/opportunityStageViewDescriptor";
import { OperationalGraphView } from "../OperationalGraphView";
import type { OperationalActionPayload, OperationalGraphAppearance, OperationalGraphViewProps } from "../types";

export type OpportunityStageViewAction = "advance";
export type OpportunityStageViewActionPayload = OperationalActionPayload<OpportunityStageViewAction>;
export type OpportunityStageViewProps = OperationalGraphViewProps<OpportunityStageViewAction>;
export type OpportunityStageViewAppearance = OperationalGraphAppearance;
export { opportunityStageViewDescriptor };
export function OpportunityStageView(props: OpportunityStageViewProps) {
  return <OperationalGraphView descriptor={opportunityStageViewDescriptor} props={props} />;
}
