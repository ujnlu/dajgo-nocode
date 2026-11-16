import { contractRenewalViewDescriptor } from "../descriptors/contractRenewalViewDescriptor";
import { OperationalTimelineView } from "../OperationalTimelineView";
import type { OperationalActionPayload, OperationalTimelineAppearance, OperationalTimelineViewProps } from "../types";

export type ContractRenewalViewAction = "renew";
export type ContractRenewalViewActionPayload = OperationalActionPayload<ContractRenewalViewAction>;
export type ContractRenewalViewProps = OperationalTimelineViewProps<ContractRenewalViewAction>;
export type ContractRenewalViewAppearance = OperationalTimelineAppearance;
export { contractRenewalViewDescriptor };
export function ContractRenewalView(props: ContractRenewalViewProps) {
  return <OperationalTimelineView descriptor={contractRenewalViewDescriptor} props={props} />;
}
