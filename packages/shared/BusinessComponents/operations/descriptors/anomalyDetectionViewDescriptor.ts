import { operationalDescriptor } from "./descriptor-factory";

export const anomalyDetectionViewDescriptor = operationalDescriptor({
  name: "AnomalyDetectionView",
  family: "analytics",
  description: "Supplied anomaly signals with explicit acknowledgment.",
  capabilities: ["anomaly-signals", "signal-status", "acknowledgment"],
  fieldCandidates: ["label", "value", "status"],
  requiredInputs: ["metrics"],
  actions: ["acknowledge"],
  useWhen: "A detector has already supplied anomaly facts.",
  avoidWhen: "The component would need to detect anomalies itself.",
});
