import { operationalDescriptor } from "./descriptor-factory";

export const knowledgeSuggestionViewDescriptor = operationalDescriptor({
  name: "KnowledgeSuggestionView",
  family: "queue",
  description: "Knowledge suggestion queue with accept and reject authority.",
  capabilities: ["suggestion-queue", "acceptance", "rejection"],
  fieldCandidates: ["title", "status"],
  requiredInputs: ["items", "permissions"],
  actions: ["accept", "reject"],
  useWhen: "Reviewers decide supplied knowledge suggestions.",
  avoidWhen: "Suggestions have not been generated upstream.",
});
