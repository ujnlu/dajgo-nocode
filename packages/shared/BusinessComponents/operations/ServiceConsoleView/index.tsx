import { serviceConsoleViewDescriptor } from "../descriptors/serviceConsoleViewDescriptor";
import { OperationalQueueView } from "../OperationalQueueView";
import type {
  OperationalActionPayload,
  OperationalQueueAppearance,
  OperationalQueueViewProps,
} from "../types";

export type ServiceConsoleViewAction = "assign" | "escalate";
export type ServiceConsoleViewActionPayload =
  OperationalActionPayload<ServiceConsoleViewAction>;
export type ServiceConsoleViewProps =
  OperationalQueueViewProps<ServiceConsoleViewAction>;
export type ServiceConsoleViewAppearance = OperationalQueueAppearance;
export { serviceConsoleViewDescriptor };

export function ServiceConsoleView(props: ServiceConsoleViewProps) {
  return (
    <OperationalQueueView
      descriptor={serviceConsoleViewDescriptor}
      props={props}
    />
  );
}
