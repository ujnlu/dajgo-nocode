import { ContractRenewalView } from "../../operations/ContractRenewalView";
import { exampleState, type OperationalExampleProps, timelineExampleProps } from "./fixtures";
export function ContractRenewalViewExample({ state = exampleState }: OperationalExampleProps) {
  return <ContractRenewalView {...timelineExampleProps} state={state} />;
}
