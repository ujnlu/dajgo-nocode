import { experimentBoardViewDescriptor } from "../descriptors/experimentBoardViewDescriptor";
import { OperationalAnalyticsView } from "../OperationalAnalyticsView";
import type { OperationalActionPayload, OperationalAnalyticsAppearance, OperationalAnalyticsViewProps } from "../types";
export type ExperimentBoardViewAction = "promote" | "pause";
export type ExperimentBoardViewActionPayload = OperationalActionPayload<ExperimentBoardViewAction>;
export type ExperimentBoardViewProps = OperationalAnalyticsViewProps<ExperimentBoardViewAction>;
export type ExperimentBoardViewAppearance = OperationalAnalyticsAppearance;
export { experimentBoardViewDescriptor };
export function ExperimentBoardView(props: ExperimentBoardViewProps) {
  return <OperationalAnalyticsView descriptor={experimentBoardViewDescriptor} props={props} />;
}
