import { customerJourneyViewDescriptor } from "../descriptors/customerJourneyViewDescriptor";
import { OperationalTimelineView } from "../OperationalTimelineView";
import type { OperationalActionPayload, OperationalTimelineAppearance, OperationalTimelineViewProps } from "../types";

export type CustomerJourneyViewAction = "select";
export type CustomerJourneyViewActionPayload = OperationalActionPayload<CustomerJourneyViewAction>;
export type CustomerJourneyViewProps = OperationalTimelineViewProps<CustomerJourneyViewAction>;
export type CustomerJourneyViewAppearance = OperationalTimelineAppearance;
export { customerJourneyViewDescriptor };
export function CustomerJourneyView(props: CustomerJourneyViewProps) {
  return <OperationalTimelineView descriptor={customerJourneyViewDescriptor} props={props} />;
}
