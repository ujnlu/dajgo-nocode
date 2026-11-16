import { operationalDescriptor } from "./descriptor-factory";

export const relationshipGraphViewDescriptor = operationalDescriptor({
  name: "RelationshipGraphView",
  family: "graph",
  description: "Explicit nodes and edges with guarded node selection.",
  capabilities: ["relationship-graph", "node-selection", "edge-inspection"],
  fieldCandidates: ["label", "status", "sourceId", "targetId"],
  requiredInputs: ["nodes", "edges"],
  actions: ["select"],
  useWhen: "Known relationships must be explored.",
  avoidWhen: "Relationships are missing or must be inferred.",
});
