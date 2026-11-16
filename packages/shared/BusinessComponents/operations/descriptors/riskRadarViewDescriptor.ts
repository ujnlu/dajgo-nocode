import { operationalDescriptor } from "./descriptor-factory";

export const riskRadarViewDescriptor = operationalDescriptor({
  name: "RiskRadarView",
  family: "analytics",
  description: "Supplied risk measures and acknowledgment authority.",
  capabilities: ["risk-monitoring", "risk-status", "acknowledgment"],
  fieldCandidates: ["label", "value", "status"],
  requiredInputs: ["metrics"],
  actions: ["acknowledge"],
  useWhen: "Explicit risk measures require operational attention.",
  avoidWhen: "Risk scores have not been supplied.",
});
