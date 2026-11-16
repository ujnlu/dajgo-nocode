import { CampaignROIView } from "../../operations/CampaignROIView";
import { analyticsExampleProps, exampleState, type OperationalExampleProps } from "./fixtures";
export function CampaignROIViewExample({ state = exampleState }: OperationalExampleProps) { return <CampaignROIView {...analyticsExampleProps} state={state} />; }
