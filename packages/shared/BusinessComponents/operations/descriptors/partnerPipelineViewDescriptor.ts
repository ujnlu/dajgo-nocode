import { operationalDescriptor } from "./descriptor-factory";

export const partnerPipelineViewDescriptor = operationalDescriptor({
  name: "PartnerPipelineView",
  family: "graph",
  description: "Explicit partner pipeline graph with promotion transitions.",
  capabilities: ["partner-pipeline", "relationship-inspection", "promotion"],
  fieldCandidates: ["label", "status", "sourceId", "targetId"],
  requiredInputs: ["nodes", "edges"],
  actions: ["promote"],
  useWhen: "Supplied partner stages require authorized promotion.",
  avoidWhen: "Partner scope or transitions are unknown.",
});
