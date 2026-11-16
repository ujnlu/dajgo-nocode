import { riskRadarViewDescriptor } from "../descriptors/riskRadarViewDescriptor";
import { OperationalAnalyticsView } from "../OperationalAnalyticsView";
import type { OperationalActionPayload, OperationalAnalyticsAppearance, OperationalAnalyticsViewProps } from "../types";
export type RiskRadarViewAction = "acknowledge";
export type RiskRadarViewActionPayload = OperationalActionPayload<RiskRadarViewAction>;
export type RiskRadarViewProps = OperationalAnalyticsViewProps<RiskRadarViewAction>;
export type RiskRadarViewAppearance = OperationalAnalyticsAppearance;
export { riskRadarViewDescriptor };
export function RiskRadarView(props: RiskRadarViewProps) {
  return <OperationalAnalyticsView descriptor={riskRadarViewDescriptor} props={props} />;
}
