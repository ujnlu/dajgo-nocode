import { taskTriageViewDescriptor } from "../descriptors/taskTriageViewDescriptor";
import { OperationalQueueView } from "../OperationalQueueView";
import type {
  OperationalActionPayload,
  OperationalQueueAppearance,
  OperationalQueueViewProps,
} from "../types";

export type TaskTriageViewAction = "assign";
export type TaskTriageViewActionPayload =
  OperationalActionPayload<TaskTriageViewAction>;
export type TaskTriageViewProps =
  OperationalQueueViewProps<TaskTriageViewAction>;
export type TaskTriageViewAppearance = OperationalQueueAppearance;
export { taskTriageViewDescriptor };

export function TaskTriageView(props: TaskTriageViewProps) {
  return (
    <OperationalQueueView descriptor={taskTriageViewDescriptor} props={props} />
  );
}
