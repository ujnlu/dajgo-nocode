import { operationalDescriptor } from "./descriptor-factory";

export const slaMonitorViewDescriptor = operationalDescriptor({
  name: "SLAMonitorView",
  family: "analytics",
  description: "SLA measures with guarded escalation.",
  capabilities: ["sla-monitoring", "threshold-status", "escalation"],
  fieldCandidates: ["label", "value", "status"],
  requiredInputs: ["metrics", "permissions"],
  actions: ["escalate"],
  useWhen: "Supplied SLA status can be escalated by an authorized user.",
  avoidWhen: "SLA thresholds would be guessed locally.",
});
