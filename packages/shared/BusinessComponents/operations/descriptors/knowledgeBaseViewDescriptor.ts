import { operationalDescriptor } from "./descriptor-factory";

export const knowledgeBaseViewDescriptor = operationalDescriptor({
  name: "KnowledgeBaseView",
  family: "composite",
  description: "Knowledge record summary with guarded updates.",
  capabilities: ["knowledge-record", "field-summary", "record-update"],
  fieldCandidates: ["title", "status", "fields"],
  requiredInputs: ["record", "proposedFields"],
  actions: ["update"],
  useWhen: "One authorized knowledge record needs review.",
  avoidWhen: "A full document editor is required.",
});
