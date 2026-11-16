import { CustomerSuccessView } from "../../operations/CustomerSuccessView";
import { analyticsExampleProps, exampleState, type OperationalExampleProps } from "./fixtures";
export function CustomerSuccessViewExample({ state = exampleState }: OperationalExampleProps) { return <CustomerSuccessView {...analyticsExampleProps} state={state} />; }
