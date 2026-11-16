import { ServiceConsoleView } from "../../operations/ServiceConsoleView";
import { exampleState, type OperationalExampleProps, queueExampleProps } from "./fixtures";
export function ServiceConsoleViewExample({ state = exampleState }: OperationalExampleProps) {
  return <ServiceConsoleView {...queueExampleProps} state={state} />;
}
