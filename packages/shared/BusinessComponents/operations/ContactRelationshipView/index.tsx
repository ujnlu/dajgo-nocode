import { contactRelationshipViewDescriptor } from "../descriptors/contactRelationshipViewDescriptor";
import { OperationalGraphView } from "../OperationalGraphView";
import type { OperationalActionPayload, OperationalGraphAppearance, OperationalGraphViewProps } from "../types";

export type ContactRelationshipViewAction = "select";
export type ContactRelationshipViewActionPayload = OperationalActionPayload<ContactRelationshipViewAction>;
export type ContactRelationshipViewProps = OperationalGraphViewProps<ContactRelationshipViewAction>;
export type ContactRelationshipViewAppearance = OperationalGraphAppearance;
export { contactRelationshipViewDescriptor };
export function ContactRelationshipView(props: ContactRelationshipViewProps) {
  return <OperationalGraphView descriptor={contactRelationshipViewDescriptor} props={props} />;
}
