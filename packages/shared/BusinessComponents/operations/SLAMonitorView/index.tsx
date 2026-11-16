import { slaMonitorViewDescriptor } from "../descriptors/slaMonitorViewDescriptor";
import { OperationalAnalyticsView } from "../OperationalAnalyticsView";
import type { OperationalActionPayload, OperationalAnalyticsAppearance, OperationalAnalyticsViewProps } from "../types";
export type SLAMonitorViewAction = "escalate";
export type SLAMonitorViewActionPayload = OperationalActionPayload<SLAMonitorViewAction>;
export type SLAMonitorViewProps = OperationalAnalyticsViewProps<SLAMonitorViewAction>;
export type SLAMonitorViewAppearance = OperationalAnalyticsAppearance;
export { slaMonitorViewDescriptor };
export function SLAMonitorView(props: SLAMonitorViewProps) {
  return <OperationalAnalyticsView descriptor={slaMonitorViewDescriptor} props={props} />;
}
