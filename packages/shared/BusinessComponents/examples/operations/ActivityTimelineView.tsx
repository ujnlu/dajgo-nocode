import { ActivityTimelineView } from "../../operations/ActivityTimelineView";
import { exampleState, type OperationalExampleProps, timelineExampleProps } from "./fixtures";
export function ActivityTimelineViewExample({ state = exampleState }: OperationalExampleProps) {
  return <ActivityTimelineView {...timelineExampleProps} state={state} />;
}
