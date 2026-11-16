import { customer360ViewDescriptor } from "../descriptors/customer360ViewDescriptor";
import { OperationalCompositeView } from "../OperationalCompositeView";
import type { OperationalActionPayload, OperationalCompositeAppearance, OperationalCompositeViewProps } from "../types";
export type Customer360ViewAction = "update";
export type Customer360ViewActionPayload = OperationalActionPayload<Customer360ViewAction>;
export type Customer360ViewProps = OperationalCompositeViewProps<Customer360ViewAction>;
export type Customer360ViewAppearance = OperationalCompositeAppearance;
export { customer360ViewDescriptor };
export function Customer360View(props: Customer360ViewProps) {
  return <OperationalCompositeView descriptor={customer360ViewDescriptor} props={props} />;
}
