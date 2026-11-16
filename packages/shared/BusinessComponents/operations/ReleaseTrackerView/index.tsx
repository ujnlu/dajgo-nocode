import { releaseTrackerViewDescriptor } from "../descriptors/releaseTrackerViewDescriptor";
import { OperationalTimelineView } from "../OperationalTimelineView";
import type { OperationalActionPayload, OperationalTimelineAppearance, OperationalTimelineViewProps } from "../types";

export type ReleaseTrackerViewAction = "publish" | "pause";
export type ReleaseTrackerViewActionPayload = OperationalActionPayload<ReleaseTrackerViewAction>;
export type ReleaseTrackerViewProps = OperationalTimelineViewProps<ReleaseTrackerViewAction>;
export type ReleaseTrackerViewAppearance = OperationalTimelineAppearance;
export { releaseTrackerViewDescriptor };
export function ReleaseTrackerView(props: ReleaseTrackerViewProps) {
  return <OperationalTimelineView descriptor={releaseTrackerViewDescriptor} props={props} />;
}
