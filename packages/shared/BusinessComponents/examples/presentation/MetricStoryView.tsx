import { MetricStoryView } from "../../presentation/MetricStoryView";

export default function MetricStoryViewExample() {
  return (
    <MetricStoryView
      state={{ status: "ready" }}
      labels={{ title: "Measured outcomes" }}
      metrics={[
        {
          id: "completion",
          label: "Completion",
          value: "92%",
          narrative: "Most participants complete the full sequence.",
          proof: "Measured quarterly",
        },
      ]}
    />
  );
}
