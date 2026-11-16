import { operationalDescriptor } from "./descriptor-factory";

export const territoryBoardViewDescriptor = operationalDescriptor({
  name: "TerritoryBoardView",
  family: "graph",
  description: "Explicit territory relationships and selection.",
  capabilities: ["territory-map", "relationship-inspection", "selection"],
  fieldCandidates: ["label", "status", "sourceId", "targetId"],
  requiredInputs: ["nodes", "edges"],
  actions: ["select"],
  useWhen: "Declared territory relationships need navigation.",
  avoidWhen: "Territory ownership would be inferred.",
});
