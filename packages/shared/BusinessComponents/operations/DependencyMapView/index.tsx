import { dependencyMapViewDescriptor } from "../descriptors/dependencyMapViewDescriptor";
import { OperationalGraphView } from "../OperationalGraphView";
import type { OperationalActionPayload, OperationalGraphAppearance, OperationalGraphViewProps } from "../types";

export type DependencyMapViewAction = "select";
export type DependencyMapViewActionPayload = OperationalActionPayload<DependencyMapViewAction>;
export type DependencyMapViewProps = OperationalGraphViewProps<DependencyMapViewAction>;
export type DependencyMapViewAppearance = OperationalGraphAppearance;
export { dependencyMapViewDescriptor };
export function DependencyMapView(props: DependencyMapViewProps) {
  return <OperationalGraphView descriptor={dependencyMapViewDescriptor} props={props} />;
}
