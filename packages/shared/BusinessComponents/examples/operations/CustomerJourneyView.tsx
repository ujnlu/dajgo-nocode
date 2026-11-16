import { CustomerJourneyView } from "../../operations/CustomerJourneyView";
import { exampleState, type OperationalExampleProps, timelineExampleProps } from "./fixtures";
export function CustomerJourneyViewExample({ state = exampleState }: OperationalExampleProps) {
  return <CustomerJourneyView {...timelineExampleProps} state={state} />;
}
