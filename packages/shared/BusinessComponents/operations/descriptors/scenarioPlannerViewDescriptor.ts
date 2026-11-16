import { operationalDescriptor } from "./descriptor-factory";

export const scenarioPlannerViewDescriptor = operationalDescriptor({
  name: "ScenarioPlannerView",
  family: "analytics",
  description: "Selection among supplied scenario outcomes.",
  capabilities: ["scenario-comparison", "decision-support", "scenario-selection"],
  fieldCandidates: ["label", "value", "status"],
  requiredInputs: ["metrics", "permissions"],
  actions: ["select-scenario"],
  useWhen: "Users compare precomputed scenarios.",
  avoidWhen: "The browser would need to invent projections.",
});
