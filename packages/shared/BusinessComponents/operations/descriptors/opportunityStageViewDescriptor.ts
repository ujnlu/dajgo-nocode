import { operationalDescriptor } from "./descriptor-factory";

export const opportunityStageViewDescriptor = operationalDescriptor({
  name: "OpportunityStageView",
  family: "graph",
  description: "Explicit opportunity stage relationships and advancement.",
  capabilities: ["stage-map", "stage-selection", "stage-transition"],
  fieldCandidates: ["label", "status", "sourceId", "targetId"],
  requiredInputs: ["nodes", "edges"],
  actions: ["advance"],
  useWhen: "Declared opportunity stages and transitions need inspection.",
  avoidWhen: "Stage transitions are not supplied.",
});
