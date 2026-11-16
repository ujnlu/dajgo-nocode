import { resourceUtilizationViewDescriptor } from "../descriptors/resourceUtilizationViewDescriptor";
import { OperationalAnalyticsView } from "../OperationalAnalyticsView";
import type { OperationalActionPayload, OperationalAnalyticsAppearance, OperationalAnalyticsViewProps } from "../types";
export type ResourceUtilizationViewAction = "select";
export type ResourceUtilizationViewActionPayload = OperationalActionPayload<ResourceUtilizationViewAction>;
export type ResourceUtilizationViewProps = OperationalAnalyticsViewProps<ResourceUtilizationViewAction>;
export type ResourceUtilizationViewAppearance = OperationalAnalyticsAppearance;
export { resourceUtilizationViewDescriptor };
export function ResourceUtilizationView(props: ResourceUtilizationViewProps) {
  return <OperationalAnalyticsView descriptor={resourceUtilizationViewDescriptor} props={props} />;
}
