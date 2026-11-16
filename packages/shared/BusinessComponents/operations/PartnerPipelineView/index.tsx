import { partnerPipelineViewDescriptor } from "../descriptors/partnerPipelineViewDescriptor";
import { OperationalGraphView } from "../OperationalGraphView";
import type { OperationalActionPayload, OperationalGraphAppearance, OperationalGraphViewProps } from "../types";

export type PartnerPipelineViewAction = "promote";
export type PartnerPipelineViewActionPayload = OperationalActionPayload<PartnerPipelineViewAction>;
export type PartnerPipelineViewProps = OperationalGraphViewProps<PartnerPipelineViewAction>;
export type PartnerPipelineViewAppearance = OperationalGraphAppearance;
export { partnerPipelineViewDescriptor };
export function PartnerPipelineView(props: PartnerPipelineViewProps) {
  return <OperationalGraphView descriptor={partnerPipelineViewDescriptor} props={props} />;
}
