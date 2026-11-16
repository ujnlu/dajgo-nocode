import { operationalDescriptor } from "./descriptor-factory";

export const customerJourneyViewDescriptor = operationalDescriptor({
  name: "CustomerJourneyView",
  family: "timeline",
  description: "Authorized journey events in temporal order.",
  capabilities: ["journey-events", "temporal-ordering", "event-selection"],
  fieldCandidates: ["title", "status", "occurredAt"],
  requiredInputs: ["events"],
  actions: ["select"],
  useWhen: "Supplied customer touchpoints need chronological review.",
  avoidWhen: "Private touchpoints are outside the provided scope.",
});
