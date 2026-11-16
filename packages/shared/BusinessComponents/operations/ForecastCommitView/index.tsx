import { forecastCommitViewDescriptor } from "../descriptors/forecastCommitViewDescriptor";
import { OperationalQueueView } from "../OperationalQueueView";
import type {
  OperationalActionPayload,
  OperationalQueueAppearance,
  OperationalQueueViewProps,
} from "../types";

export type ForecastCommitViewAction = "commit";
export type ForecastCommitViewActionPayload =
  OperationalActionPayload<ForecastCommitViewAction>;
export type ForecastCommitViewProps =
  OperationalQueueViewProps<ForecastCommitViewAction>;
export type ForecastCommitViewAppearance = OperationalQueueAppearance;
export { forecastCommitViewDescriptor };

export function ForecastCommitView(props: ForecastCommitViewProps) {
  return (
    <OperationalQueueView
      descriptor={forecastCommitViewDescriptor}
      props={props}
    />
  );
}
