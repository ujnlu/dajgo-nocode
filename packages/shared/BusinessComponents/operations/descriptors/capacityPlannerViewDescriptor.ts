import { operationalDescriptor } from "./descriptor-factory";

export const capacityPlannerViewDescriptor = operationalDescriptor({
  name: "CapacityPlannerView",
  family: "schedule",
  description: "Validated capacity windows with guarded moves.",
  capabilities: ["capacity-planning", "temporal-validation", "schedule-move"],
  fieldCandidates: ["title", "status", "start", "end", "resourceId"],
  requiredInputs: [
    "entries",
    "proposedStart",
    "proposedEnd",
    "proposedResourceId",
  ],
  actions: ["move"],
  useWhen: "Supplied capacity windows need rescheduling.",
  avoidWhen: "Temporal values are incomplete or invalid.",
});
