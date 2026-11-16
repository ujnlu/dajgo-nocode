import { operationalDescriptor } from "./descriptor-factory";

export const salesCadenceViewDescriptor = operationalDescriptor({
  name: "SalesCadenceView",
  family: "timeline",
  description: "Cadence events with explicit advance and pause authority.",
  capabilities: ["cadence-timeline", "step-status", "cadence-transition"],
  fieldCandidates: ["title", "status", "occurredAt"],
  requiredInputs: ["events"],
  actions: ["advance", "pause"],
  useWhen: "Declared cadence steps require authorized progression.",
  avoidWhen: "The cadence definition is missing.",
});
