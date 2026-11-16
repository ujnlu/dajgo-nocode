import { operationalDescriptor } from "./descriptor-factory";

export const resourceUtilizationViewDescriptor = operationalDescriptor({
  name: "ResourceUtilizationView",
  family: "analytics",
  description: "Explicit utilization values by supplied resource.",
  capabilities: ["resource-utilization", "metric-status", "selection"],
  fieldCandidates: ["label", "value", "status"],
  requiredInputs: ["metrics"],
  actions: ["select"],
  useWhen: "Precomputed utilization requires comparison.",
  avoidWhen: "Raw schedules need aggregation.",
});
