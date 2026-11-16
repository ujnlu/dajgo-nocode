import { operationalDescriptor } from "./descriptor-factory";

export const approvalCenterViewDescriptor = operationalDescriptor({
  name: "ApprovalCenterView",
  family: "queue",
  description: "Authority-preserving approval queue with explicit decisions.",
  capabilities: ["approval-queue", "approve", "reject"],
  fieldCandidates: ["title", "status", "ownerId"],
  requiredInputs: ["items", "permissions"],
  actions: ["approve", "reject"],
  useWhen: "Authorized reviewers decide supplied pending requests.",
  avoidWhen: "The workflow has no explicit approval authority.",
});
