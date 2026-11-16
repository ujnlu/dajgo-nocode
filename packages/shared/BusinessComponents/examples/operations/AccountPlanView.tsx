import { AccountPlanView } from "../../operations/AccountPlanView";
import { compositeExampleProps, exampleState, type OperationalExampleProps } from "./fixtures";
export function AccountPlanViewExample({ state = exampleState }: OperationalExampleProps) { return <AccountPlanView {...compositeExampleProps} state={state} />; }
