import { CommissionTrackerView } from "../../enterprise/CommissionTrackerView";

export function CommissionTrackerViewExample() {
  return (
    <CommissionTrackerView
      entries={[
        {
          id: "commission-1",
          label: "Quarter",
          status: "pending",
          inputs: { baseAmount: 100, rate: 0.1 },
        },
      ]}
      state={{ status: "ready" }}
      labels={{ title: "Commission tracker" }}
      permissions={{ canCreate: false, canUpdate: false, canDelete: false }}
    />
  );
}
