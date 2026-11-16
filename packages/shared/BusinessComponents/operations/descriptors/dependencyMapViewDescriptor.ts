import { operationalDescriptor } from "./descriptor-factory";

export const dependencyMapViewDescriptor = operationalDescriptor({
  name: "DependencyMapView",
  family: "graph",
  description: "Explicit dependency nodes and edges.",
  capabilities: ["dependency-map", "node-selection", "edge-inspection"],
  fieldCandidates: ["label", "status", "sourceId", "targetId"],
  requiredInputs: ["nodes", "edges"],
  actions: ["select"],
  useWhen: "Supplied dependencies must be inspected.",
  avoidWhen: "Dependencies would be inferred from proximity.",
});
