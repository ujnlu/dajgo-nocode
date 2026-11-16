import { insightsBoardViewDescriptor } from "../descriptors/insightsBoardViewDescriptor";
import { OperationalAnalyticsView } from "../OperationalAnalyticsView";
import type { OperationalActionPayload, OperationalAnalyticsAppearance, OperationalAnalyticsViewProps } from "../types";
export type InsightsBoardViewAction = "select";
export type InsightsBoardViewActionPayload = OperationalActionPayload<InsightsBoardViewAction>;
export type InsightsBoardViewProps = OperationalAnalyticsViewProps<InsightsBoardViewAction>;
export type InsightsBoardViewAppearance = OperationalAnalyticsAppearance;
export { insightsBoardViewDescriptor };
export function InsightsBoardView(props: InsightsBoardViewProps) {
  return <OperationalAnalyticsView descriptor={insightsBoardViewDescriptor} props={props} />;
}
