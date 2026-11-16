import { operationalDescriptor } from "./descriptor-factory";

export const shiftSchedulerViewDescriptor = operationalDescriptor({
  name: "ShiftSchedulerView",
  family: "schedule",
  description: "Validated shifts with expected-time move payloads.",
  capabilities: ["shift-scheduling", "resource-time", "schedule-move"],
  fieldCandidates: ["title", "status", "start", "end", "resourceId"],
  requiredInputs: [
    "entries",
    "permissions",
    "proposedStart",
    "proposedEnd",
    "proposedResourceId",
  ],
  actions: ["move"],
  useWhen: "Authorized schedulers move supplied shifts.",
  avoidWhen: "The UI would infer staff availability.",
});
