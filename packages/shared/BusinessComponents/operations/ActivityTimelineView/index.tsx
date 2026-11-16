import { activityTimelineViewDescriptor } from "../descriptors/activityTimelineViewDescriptor";
import { OperationalTimelineView } from "../OperationalTimelineView";
import type { OperationalActionPayload, OperationalTimelineAppearance, OperationalTimelineViewProps } from "../types";

export type ActivityTimelineViewAction = "open";
export type ActivityTimelineViewActionPayload = OperationalActionPayload<ActivityTimelineViewAction>;
export type ActivityTimelineViewProps = OperationalTimelineViewProps<ActivityTimelineViewAction>;
export type ActivityTimelineViewAppearance = OperationalTimelineAppearance;
export { activityTimelineViewDescriptor };
export function ActivityTimelineView(props: ActivityTimelineViewProps) {
  return <OperationalTimelineView descriptor={activityTimelineViewDescriptor} props={props} />;
}
