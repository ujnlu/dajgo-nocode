import { AuditTrailView } from "../../operations/AuditTrailView";
import { exampleState, type OperationalExampleProps, timelineExampleProps } from "./fixtures";
export function AuditTrailViewExample({ state = exampleState }: OperationalExampleProps) {
  return <AuditTrailView {...timelineExampleProps} state={state} />;
}
