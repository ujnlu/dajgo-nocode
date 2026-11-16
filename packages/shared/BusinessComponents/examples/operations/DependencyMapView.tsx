import { DependencyMapView } from "../../operations/DependencyMapView";
import { exampleState, graphExampleProps, type OperationalExampleProps } from "./fixtures";
export function DependencyMapViewExample({ state = exampleState }: OperationalExampleProps) { return <DependencyMapView {...graphExampleProps} state={state} />; }
