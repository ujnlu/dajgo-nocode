import { operationalDescriptor } from "./descriptor-factory";

export const activityTimelineViewDescriptor = operationalDescriptor({
  name: "ActivityTimelineView",
  family: "timeline",
  description: "Scoped activity events with explicit opening.",
  capabilities: ["activity-history", "temporal-ordering", "event-open"],
  fieldCandidates: ["title", "status", "occurredAt", "actorId"],
  requiredInputs: ["events"],
  actions: ["open"],
  useWhen: "Supplied activities need chronological review.",
  avoidWhen: "Activities are outside the authorized record scope.",
});
