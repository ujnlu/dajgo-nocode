import { operationalDescriptor } from "./descriptor-factory";

export const taskTriageViewDescriptor = operationalDescriptor({
  name: "TaskTriageView",
  family: "queue",
  description: "Task queue with explicit assignment targets.",
  capabilities: ["task-triage", "assignment", "queue-status"],
  fieldCandidates: ["title", "status", "actionTargetId"],
  requiredInputs: ["items", "permissions"],
  actions: ["assign"],
  useWhen: "Operators assign queued tasks to supplied targets.",
  avoidWhen: "Owner visibility or assignment targets are unknown.",
});
