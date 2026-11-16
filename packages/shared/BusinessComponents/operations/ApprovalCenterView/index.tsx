import { approvalCenterViewDescriptor } from "../descriptors/approvalCenterViewDescriptor";
import { OperationalQueueView } from "../OperationalQueueView";
import type {
  OperationalActionPayload,
  OperationalQueueAppearance,
  OperationalQueueViewProps,
} from "../types";

export type ApprovalCenterViewAction = "approve" | "reject";
export type ApprovalCenterViewActionPayload =
  OperationalActionPayload<ApprovalCenterViewAction>;
export type ApprovalCenterViewProps =
  OperationalQueueViewProps<ApprovalCenterViewAction>;
export type ApprovalCenterViewAppearance = OperationalQueueAppearance;
export { approvalCenterViewDescriptor };

export function ApprovalCenterView(props: ApprovalCenterViewProps) {
  return (
    <OperationalQueueView
      descriptor={approvalCenterViewDescriptor}
      props={props}
    />
  );
}
