import { shiftSchedulerViewDescriptor } from "../descriptors/shiftSchedulerViewDescriptor";
import { OperationalScheduleView } from "../OperationalScheduleView";
import type { OperationalActionPayload, OperationalScheduleAppearance, OperationalScheduleViewProps } from "../types";
export type ShiftSchedulerViewAction = "move";
export type ShiftSchedulerViewActionPayload = OperationalActionPayload<ShiftSchedulerViewAction>;
export type ShiftSchedulerViewProps = OperationalScheduleViewProps<ShiftSchedulerViewAction>;
export type ShiftSchedulerViewAppearance = OperationalScheduleAppearance;
export { shiftSchedulerViewDescriptor };
export function ShiftSchedulerView(props: ShiftSchedulerViewProps) {
  return <OperationalScheduleView descriptor={shiftSchedulerViewDescriptor} props={props} />;
}
