import { operationalDescriptor } from "./descriptor-factory";

export const serviceConsoleViewDescriptor = operationalDescriptor({
  name: "ServiceConsoleView",
  family: "queue",
  description: "Scoped service queue with assignment and escalation.",
  capabilities: ["service-queue", "assignment", "escalation"],
  fieldCandidates: ["title", "status", "ownerId", "actionTargetId"],
  requiredInputs: ["items", "permissions"],
  actions: ["assign", "escalate"],
  useWhen: "Authorized service work needs triage.",
  avoidWhen: "Cases are outside the supplied record scope.",
});
