import { operationalDescriptor } from "./descriptor-factory";

export const campaignROIViewDescriptor = operationalDescriptor({
  name: "CampaignROIView",
  family: "analytics",
  description: "Explicit campaign return measures without local aggregation.",
  capabilities: ["campaign-metrics", "roi-comparison", "selection"],
  fieldCandidates: ["label", "value", "status"],
  requiredInputs: ["metrics"],
  actions: ["select"],
  useWhen: "Precomputed campaign outcomes need comparison.",
  avoidWhen: "Spend and return still need aggregation.",
});
