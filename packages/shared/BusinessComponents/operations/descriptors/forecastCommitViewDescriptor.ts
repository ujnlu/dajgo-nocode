import { operationalDescriptor } from "./descriptor-factory";

export const forecastCommitViewDescriptor = operationalDescriptor({
  name: "ForecastCommitView",
  family: "queue",
  description: "Forecast review queue with guarded commit transitions.",
  capabilities: ["forecast-review", "queue-status", "commit"],
  fieldCandidates: ["title", "status", "ownerId"],
  requiredInputs: ["items", "permissions"],
  actions: ["commit"],
  useWhen: "Authorized owners commit supplied forecast items.",
  avoidWhen: "Forecast values need local calculation.",
});
