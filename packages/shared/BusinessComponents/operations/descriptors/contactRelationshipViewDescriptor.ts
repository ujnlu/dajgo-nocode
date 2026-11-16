import { operationalDescriptor } from "./descriptor-factory";

export const contactRelationshipViewDescriptor = operationalDescriptor({
  name: "ContactRelationshipView",
  family: "graph",
  description: "Explicit contact relationships with node selection.",
  capabilities: ["contact-graph", "relationship-inspection", "node-selection"],
  fieldCandidates: ["label", "status", "sourceId", "targetId"],
  requiredInputs: ["nodes", "edges"],
  actions: ["select"],
  useWhen: "Known contact links need exploration.",
  avoidWhen: "The component would infer social relationships.",
});
