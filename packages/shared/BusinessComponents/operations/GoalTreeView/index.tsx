import { goalTreeViewDescriptor } from "../descriptors/goalTreeViewDescriptor";
import { OperationalGraphView } from "../OperationalGraphView";
import type { OperationalActionPayload, OperationalGraphAppearance, OperationalGraphViewProps } from "../types";

export type GoalTreeViewAction = "select";
export type GoalTreeViewActionPayload = OperationalActionPayload<GoalTreeViewAction>;
export type GoalTreeViewProps = OperationalGraphViewProps<GoalTreeViewAction>;
export type GoalTreeViewAppearance = OperationalGraphAppearance;
export { goalTreeViewDescriptor };
export function GoalTreeView(props: GoalTreeViewProps) {
  return <OperationalGraphView descriptor={goalTreeViewDescriptor} props={props} />;
}
