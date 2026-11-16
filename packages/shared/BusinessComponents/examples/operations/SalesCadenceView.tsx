import { SalesCadenceView } from "../../operations/SalesCadenceView";
import { exampleState, type OperationalExampleProps, timelineExampleProps } from "./fixtures";
export function SalesCadenceViewExample({ state = exampleState }: OperationalExampleProps) {
  return <SalesCadenceView {...timelineExampleProps} state={state} />;
}
