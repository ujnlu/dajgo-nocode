import { accountPlanViewDescriptor } from "../descriptors/accountPlanViewDescriptor";
import { OperationalCompositeView } from "../OperationalCompositeView";
import type { OperationalActionPayload, OperationalCompositeAppearance, OperationalCompositeViewProps } from "../types";
export type AccountPlanViewAction = "update";
export type AccountPlanViewActionPayload = OperationalActionPayload<AccountPlanViewAction>;
export type AccountPlanViewProps = OperationalCompositeViewProps<AccountPlanViewAction>;
export type AccountPlanViewAppearance = OperationalCompositeAppearance;
export { accountPlanViewDescriptor };
export function AccountPlanView(props: AccountPlanViewProps) {
  return <OperationalCompositeView descriptor={accountPlanViewDescriptor} props={props} />;
}
