import { operationalDescriptor } from "./descriptor-factory";

export const insightsBoardViewDescriptor = operationalDescriptor({
  name: "InsightsBoardView",
  family: "analytics",
  description: "Explicit insight metrics without client-derived aggregates.",
  capabilities: ["insights", "metric-comparison", "selection"],
  fieldCandidates: ["label", "value", "status"],
  requiredInputs: ["metrics"],
  actions: ["select"],
  useWhen: "Supplied decisions need comparable evidence.",
  avoidWhen: "Metrics must be computed from raw records in the component.",
});
