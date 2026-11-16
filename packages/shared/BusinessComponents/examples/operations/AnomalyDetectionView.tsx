import { AnomalyDetectionView } from "../../operations/AnomalyDetectionView";
import { analyticsExampleProps, exampleState, type OperationalExampleProps } from "./fixtures";
export function AnomalyDetectionViewExample({ state = exampleState }: OperationalExampleProps) { return <AnomalyDetectionView {...analyticsExampleProps} state={state} />; }
