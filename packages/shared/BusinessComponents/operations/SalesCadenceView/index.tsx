import { salesCadenceViewDescriptor } from "../descriptors/salesCadenceViewDescriptor";
import { OperationalTimelineView } from "../OperationalTimelineView";
import type { OperationalActionPayload, OperationalTimelineAppearance, OperationalTimelineViewProps } from "../types";

export type SalesCadenceViewAction = "advance" | "pause";
export type SalesCadenceViewActionPayload = OperationalActionPayload<SalesCadenceViewAction>;
export type SalesCadenceViewProps = OperationalTimelineViewProps<SalesCadenceViewAction>;
export type SalesCadenceViewAppearance = OperationalTimelineAppearance;
export { salesCadenceViewDescriptor };
export function SalesCadenceView(props: SalesCadenceViewProps) {
  return <OperationalTimelineView descriptor={salesCadenceViewDescriptor} props={props} />;
}
