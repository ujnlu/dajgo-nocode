import { operationalDescriptor } from "./descriptor-factory";

export const customerSuccessViewDescriptor = operationalDescriptor({
  name: "CustomerSuccessView",
  family: "analytics",
  description: "Supplied success measures with guarded escalation.",
  capabilities: ["success-metrics", "health-status", "escalation"],
  fieldCandidates: ["label", "value", "status"],
  requiredInputs: ["metrics"],
  actions: ["escalate"],
  useWhen: "Explicit customer health evidence needs operational response.",
  avoidWhen: "Health scores need client-side inference.",
});
