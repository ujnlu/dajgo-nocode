import { operationalDescriptor } from "./descriptor-factory";

export const goalTreeViewDescriptor = operationalDescriptor({
  name: "GoalTreeView",
  family: "graph",
  description: "Explicit goal hierarchy and dependencies.",
  capabilities: ["goal-hierarchy", "goal-selection", "relationship-inspection"],
  fieldCandidates: ["label", "status", "sourceId", "targetId"],
  requiredInputs: ["nodes", "edges"],
  actions: ["select"],
  useWhen: "Known goal relationships need navigation.",
  avoidWhen: "Parent-child links are unavailable.",
});
