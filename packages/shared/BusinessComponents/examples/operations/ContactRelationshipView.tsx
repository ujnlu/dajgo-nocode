import { ContactRelationshipView } from "../../operations/ContactRelationshipView";
import { exampleState, graphExampleProps, type OperationalExampleProps } from "./fixtures";
export function ContactRelationshipViewExample({ state = exampleState }: OperationalExampleProps) { return <ContactRelationshipView {...graphExampleProps} state={state} />; }
