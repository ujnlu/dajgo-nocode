import { operationalDescriptor } from "./descriptor-factory";

export const automationRunViewDescriptor = operationalDescriptor({
  name: "AutomationRunView",
  family: "timeline",
  description: "Automation execution history with guarded retry authority.",
  capabilities: ["run-history", "run-status", "retry"],
  fieldCandidates: ["title", "status", "occurredAt"],
  requiredInputs: ["events", "permissions"],
  actions: ["retry"],
  useWhen: "Operators inspect and retry supplied automation runs.",
  avoidWhen: "No backend retry authority exists.",
});
