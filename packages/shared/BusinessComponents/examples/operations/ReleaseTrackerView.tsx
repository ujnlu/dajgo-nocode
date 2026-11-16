import { ReleaseTrackerView } from "../../operations/ReleaseTrackerView";
import { exampleState, type OperationalExampleProps, timelineExampleProps } from "./fixtures";
export function ReleaseTrackerViewExample({ state = exampleState }: OperationalExampleProps) {
  return <ReleaseTrackerView {...timelineExampleProps} state={state} />;
}
