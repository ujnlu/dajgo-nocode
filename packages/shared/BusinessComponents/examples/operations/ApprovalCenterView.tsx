import { ApprovalCenterView } from "../../operations/ApprovalCenterView";
import { exampleState, type OperationalExampleProps, queueExampleProps } from "./fixtures";
export function ApprovalCenterViewExample({ state = exampleState }: OperationalExampleProps) {
  return <ApprovalCenterView {...queueExampleProps} state={state} />;
}
