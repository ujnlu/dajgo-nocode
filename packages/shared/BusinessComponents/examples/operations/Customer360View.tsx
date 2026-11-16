import { Customer360View } from "../../operations/Customer360View";
import { compositeExampleProps, exampleState, type OperationalExampleProps } from "./fixtures";
export function Customer360ViewExample({ state = exampleState }: OperationalExampleProps) { return <Customer360View {...compositeExampleProps} state={state} />; }
