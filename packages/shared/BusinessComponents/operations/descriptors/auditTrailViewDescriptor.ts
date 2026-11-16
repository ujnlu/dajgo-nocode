import { operationalDescriptor } from "./descriptor-factory";

export const auditTrailViewDescriptor = operationalDescriptor({
  name: "AuditTrailView",
  family: "timeline",
  description: "Immutable supplied audit events in temporal order.",
  capabilities: ["audit-history", "event-ordering", "event-open"],
  fieldCandidates: ["title", "status", "occurredAt", "actorId"],
  requiredInputs: ["events"],
  actions: ["open"],
  useWhen: "Users inspect an already-authorized audit history.",
  avoidWhen: "Events can be edited or inferred from display state.",
});
