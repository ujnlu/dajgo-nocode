import { TerritoryBoardView } from "../../operations/TerritoryBoardView";
import { exampleState, graphExampleProps, type OperationalExampleProps } from "./fixtures";
export function TerritoryBoardViewExample({ state = exampleState }: OperationalExampleProps) { return <TerritoryBoardView {...graphExampleProps} state={state} />; }
