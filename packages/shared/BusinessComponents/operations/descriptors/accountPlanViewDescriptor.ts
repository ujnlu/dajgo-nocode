import { operationalDescriptor } from "./descriptor-factory";

export const accountPlanViewDescriptor = operationalDescriptor({
  name: "AccountPlanView",
  family: "composite",
  description: "Account plan facts and guarded updates.",
  capabilities: ["account-plan", "field-summary", "record-update"],
  fieldCandidates: ["title", "status", "ownerId", "fields"],
  requiredInputs: ["record", "proposedFields"],
  actions: ["update"],
  useWhen: "An authorized account plan needs focused review.",
  avoidWhen: "Account scope or ownership is unknown.",
});
