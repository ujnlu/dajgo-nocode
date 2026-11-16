import { QuoteConfiguratorView } from "../../operations/QuoteConfiguratorView";
import { compositeExampleProps, exampleState, type OperationalExampleProps } from "./fixtures";
export function QuoteConfiguratorViewExample({ state = exampleState }: OperationalExampleProps) { return <QuoteConfiguratorView {...compositeExampleProps} state={state} />; }
