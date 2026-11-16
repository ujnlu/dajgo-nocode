import { operationalDescriptor } from "./descriptor-factory";

export const contractRenewalViewDescriptor = operationalDescriptor({
  name: "ContractRenewalView",
  family: "timeline",
  description: "Renewal milestones and expected-state renewal action.",
  capabilities: ["renewal-timeline", "contract-status", "renewal-transition"],
  fieldCandidates: ["title", "status", "occurredAt"],
  requiredInputs: ["events", "permissions"],
  actions: ["renew"],
  useWhen: "Supplied renewal milestones drive an authorized transition.",
  avoidWhen: "Contract authority is unavailable.",
});
