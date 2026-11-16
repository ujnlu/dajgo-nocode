import { NextBestActionView } from "../../enterprise/NextBestActionView";

export function NextBestActionViewExample() {
  return (
    <NextBestActionView
      recommendations={[
        {
          id: "recommendation-1",
          title: "Schedule follow-up",
          rationale: "Supplied rationale",
          status: "proposed",
        },
      ]}
      state={{ status: "ready" }}
      labels={{ title: "Next best actions" }}
      permissions={{ canCreate: false, canUpdate: false, canDelete: false }}
    />
  );
}
