import { feedbackClusterViewDescriptor } from "../descriptors/feedbackClusterViewDescriptor";
import { OperationalAnalyticsView } from "../OperationalAnalyticsView";
import type { OperationalActionPayload, OperationalAnalyticsAppearance, OperationalAnalyticsViewProps } from "../types";
export type FeedbackClusterViewAction = "select";
export type FeedbackClusterViewActionPayload = OperationalActionPayload<FeedbackClusterViewAction>;
export type FeedbackClusterViewProps = OperationalAnalyticsViewProps<FeedbackClusterViewAction>;
export type FeedbackClusterViewAppearance = OperationalAnalyticsAppearance;
export { feedbackClusterViewDescriptor };
export function FeedbackClusterView(props: FeedbackClusterViewProps) {
  return <OperationalAnalyticsView descriptor={feedbackClusterViewDescriptor} props={props} />;
}
