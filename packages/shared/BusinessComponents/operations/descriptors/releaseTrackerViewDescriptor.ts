import { operationalDescriptor } from "./descriptor-factory";

export const releaseTrackerViewDescriptor = operationalDescriptor({
  name: "ReleaseTrackerView",
  family: "timeline",
  description: "Release events with publish and pause transitions.",
  capabilities: ["release-history", "release-status", "release-transition"],
  fieldCandidates: ["title", "status", "occurredAt"],
  requiredInputs: ["events"],
  actions: ["publish", "pause"],
  useWhen: "Release milestones and authorized next steps share one timeline.",
  avoidWhen: "Deployment execution belongs in another system.",
});
