import { customerSuccessViewDescriptor } from "../descriptors/customerSuccessViewDescriptor";
import { OperationalAnalyticsView } from "../OperationalAnalyticsView";
import type { OperationalActionPayload, OperationalAnalyticsAppearance, OperationalAnalyticsViewProps } from "../types";
export type CustomerSuccessViewAction = "escalate";
export type CustomerSuccessViewActionPayload = OperationalActionPayload<CustomerSuccessViewAction>;
export type CustomerSuccessViewProps = OperationalAnalyticsViewProps<CustomerSuccessViewAction>;
export type CustomerSuccessViewAppearance = OperationalAnalyticsAppearance;
export { customerSuccessViewDescriptor };
export function CustomerSuccessView(props: CustomerSuccessViewProps) {
  return <OperationalAnalyticsView descriptor={customerSuccessViewDescriptor} props={props} />;
}
