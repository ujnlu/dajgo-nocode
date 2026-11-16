import { auditTrailViewDescriptor } from "../descriptors/auditTrailViewDescriptor";
import { OperationalTimelineView } from "../OperationalTimelineView";
import type { OperationalActionPayload, OperationalTimelineAppearance, OperationalTimelineViewProps } from "../types";

export type AuditTrailViewAction = "open";
export type AuditTrailViewActionPayload = OperationalActionPayload<AuditTrailViewAction>;
export type AuditTrailViewProps = OperationalTimelineViewProps<AuditTrailViewAction>;
export type AuditTrailViewAppearance = OperationalTimelineAppearance;
export { auditTrailViewDescriptor };
export function AuditTrailView(props: AuditTrailViewProps) {
  return <OperationalTimelineView descriptor={auditTrailViewDescriptor} props={props} />;
}
