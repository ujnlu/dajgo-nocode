import { operationalDescriptor } from "./descriptor-factory";

export const customer360ViewDescriptor = operationalDescriptor({
  name: "Customer360View",
  family: "composite",
  description: "Scoped customer record summary without visibility inference.",
  capabilities: ["customer-summary", "field-groups", "record-update"],
  fieldCandidates: ["title", "status", "ownerId", "fields"],
  requiredInputs: ["record", "proposedFields"],
  actions: ["update"],
  useWhen: "One already-authorized customer record needs a concise workspace.",
  avoidWhen: "Related records are outside the supplied scope.",
});
