import { leadRoutingViewDescriptor } from "../descriptors/leadRoutingViewDescriptor";
import { OperationalQueueView } from "../OperationalQueueView";
import type {
  OperationalActionPayload,
  OperationalQueueAppearance,
  OperationalQueueViewProps,
} from "../types";

export type LeadRoutingViewAction = "route";
export type LeadRoutingViewActionPayload =
  OperationalActionPayload<LeadRoutingViewAction>;
export type LeadRoutingViewProps =
  OperationalQueueViewProps<LeadRoutingViewAction>;
export type LeadRoutingViewAppearance = OperationalQueueAppearance;
export { leadRoutingViewDescriptor };

export function LeadRoutingView(props: LeadRoutingViewProps) {
  return (
    <OperationalQueueView descriptor={leadRoutingViewDescriptor} props={props} />
  );
}
