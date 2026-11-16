import { anomalyDetectionViewDescriptor } from "../descriptors/anomalyDetectionViewDescriptor";
import { OperationalAnalyticsView } from "../OperationalAnalyticsView";
import type { OperationalActionPayload, OperationalAnalyticsAppearance, OperationalAnalyticsViewProps } from "../types";
export type AnomalyDetectionViewAction = "acknowledge";
export type AnomalyDetectionViewActionPayload = OperationalActionPayload<AnomalyDetectionViewAction>;
export type AnomalyDetectionViewProps = OperationalAnalyticsViewProps<AnomalyDetectionViewAction>;
export type AnomalyDetectionViewAppearance = OperationalAnalyticsAppearance;
export { anomalyDetectionViewDescriptor };
export function AnomalyDetectionView(props: AnomalyDetectionViewProps) {
  return <OperationalAnalyticsView descriptor={anomalyDetectionViewDescriptor} props={props} />;
}
