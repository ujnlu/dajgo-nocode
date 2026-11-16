import { operationalDescriptor } from "./descriptor-factory";

export const leadRoutingViewDescriptor = operationalDescriptor({
  name: "LeadRoutingView",
  family: "queue",
  description: "Lead queue routed only to supplied targets.",
  capabilities: ["lead-queue", "routing", "assignment-target"],
  fieldCandidates: ["title", "status", "actionTargetId"],
  requiredInputs: ["items", "permissions"],
  actions: ["route"],
  useWhen: "Authorized operators route leads to supplied targets.",
  avoidWhen: "Routing rules or targets would be inferred.",
});
