import { operationalDescriptor } from "./descriptor-factory";

export const feedbackClusterViewDescriptor = operationalDescriptor({
  name: "FeedbackClusterView",
  family: "analytics",
  description: "Precomputed feedback clusters without local aggregation.",
  capabilities: ["feedback-clusters", "cluster-metrics", "selection"],
  fieldCandidates: ["label", "value", "status"],
  requiredInputs: ["metrics"],
  actions: ["select"],
  useWhen: "A backend has supplied feedback clusters.",
  avoidWhen: "Raw feedback still needs clustering.",
});
