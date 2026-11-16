import { capacityPlannerViewDescriptor } from "../descriptors/capacityPlannerViewDescriptor";
import { OperationalScheduleView } from "../OperationalScheduleView";
import type { OperationalActionPayload, OperationalScheduleAppearance, OperationalScheduleViewProps } from "../types";
export type CapacityPlannerViewAction = "move";
export type CapacityPlannerViewActionPayload = OperationalActionPayload<CapacityPlannerViewAction>;
export type CapacityPlannerViewProps = OperationalScheduleViewProps<CapacityPlannerViewAction>;
export type CapacityPlannerViewAppearance = OperationalScheduleAppearance;
export { capacityPlannerViewDescriptor };
export function CapacityPlannerView(props: CapacityPlannerViewProps) {
  return <OperationalScheduleView descriptor={capacityPlannerViewDescriptor} props={props} />;
}
