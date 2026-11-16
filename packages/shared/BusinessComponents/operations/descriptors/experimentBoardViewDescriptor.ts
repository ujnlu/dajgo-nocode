import { operationalDescriptor } from "./descriptor-factory";

export const experimentBoardViewDescriptor = operationalDescriptor({
  name: "ExperimentBoardView",
  family: "analytics",
  description: "Experiment outcomes with explicit promotion decisions.",
  capabilities: ["experiment-metrics", "comparison", "promotion"],
  fieldCandidates: ["label", "value", "status"],
  requiredInputs: ["metrics"],
  actions: ["promote", "pause"],
  useWhen: "Supplied experiment outcomes drive a guarded decision.",
  avoidWhen: "Statistics would be computed in the component.",
});
