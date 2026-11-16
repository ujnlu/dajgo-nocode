import { campaignROIViewDescriptor } from "../descriptors/campaignROIViewDescriptor";
import { OperationalAnalyticsView } from "../OperationalAnalyticsView";
import type { OperationalActionPayload, OperationalAnalyticsAppearance, OperationalAnalyticsViewProps } from "../types";
export type CampaignROIViewAction = "select";
export type CampaignROIViewActionPayload = OperationalActionPayload<CampaignROIViewAction>;
export type CampaignROIViewProps = OperationalAnalyticsViewProps<CampaignROIViewAction>;
export type CampaignROIViewAppearance = OperationalAnalyticsAppearance;
export { campaignROIViewDescriptor };
export function CampaignROIView(props: CampaignROIViewProps) {
  return <OperationalAnalyticsView descriptor={campaignROIViewDescriptor} props={props} />;
}
