import { LeadRoutingView } from "../../operations/LeadRoutingView";
import { exampleState, type OperationalExampleProps, queueExampleProps } from "./fixtures";
export function LeadRoutingViewExample({ state = exampleState }: OperationalExampleProps) {
  return <LeadRoutingView {...queueExampleProps} state={state} />;
}
