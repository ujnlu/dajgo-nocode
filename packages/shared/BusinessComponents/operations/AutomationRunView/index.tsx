import { automationRunViewDescriptor } from "../descriptors/automationRunViewDescriptor";
import { OperationalTimelineView } from "../OperationalTimelineView";
import type { OperationalActionPayload, OperationalTimelineAppearance, OperationalTimelineViewProps } from "../types";

export type AutomationRunViewAction = "retry";
export type AutomationRunViewActionPayload = OperationalActionPayload<AutomationRunViewAction>;
export type AutomationRunViewProps = OperationalTimelineViewProps<AutomationRunViewAction>;
export type AutomationRunViewAppearance = OperationalTimelineAppearance;
export { automationRunViewDescriptor };
export function AutomationRunView(props: AutomationRunViewProps) {
  return <OperationalTimelineView descriptor={automationRunViewDescriptor} props={props} />;
}
