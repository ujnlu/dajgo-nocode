import { scenarioPlannerViewDescriptor } from "../descriptors/scenarioPlannerViewDescriptor";
import { OperationalAnalyticsView } from "../OperationalAnalyticsView";
import type { OperationalActionPayload, OperationalAnalyticsAppearance, OperationalAnalyticsViewProps } from "../types";
export type ScenarioPlannerViewAction = "select-scenario";
export type ScenarioPlannerViewActionPayload = OperationalActionPayload<ScenarioPlannerViewAction>;
export type ScenarioPlannerViewProps = OperationalAnalyticsViewProps<ScenarioPlannerViewAction>;
export type ScenarioPlannerViewAppearance = OperationalAnalyticsAppearance;
export { scenarioPlannerViewDescriptor };
export function ScenarioPlannerView(props: ScenarioPlannerViewProps) {
  return <OperationalAnalyticsView descriptor={scenarioPlannerViewDescriptor} props={props} />;
}
