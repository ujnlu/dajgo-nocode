import { relationshipGraphViewDescriptor } from "../descriptors/relationshipGraphViewDescriptor";
import { OperationalGraphView } from "../OperationalGraphView";
import type { OperationalActionPayload, OperationalGraphAppearance, OperationalGraphViewProps } from "../types";

export type RelationshipGraphViewAction = "select";
export type RelationshipGraphViewActionPayload = OperationalActionPayload<RelationshipGraphViewAction>;
export type RelationshipGraphViewProps = OperationalGraphViewProps<RelationshipGraphViewAction>;
export type RelationshipGraphViewAppearance = OperationalGraphAppearance;
export { relationshipGraphViewDescriptor };
export function RelationshipGraphView(props: RelationshipGraphViewProps) {
  return <OperationalGraphView descriptor={relationshipGraphViewDescriptor} props={props} />;
}
