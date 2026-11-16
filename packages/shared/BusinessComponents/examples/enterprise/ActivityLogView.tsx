import { ActivityLogView } from "../../enterprise/ActivityLogView";

export function ActivityLogViewExample() {
  return (
    <ActivityLogView
      entries={[
        {
          id: "activity-1",
          title: "Call",
          occurredAt: "2026-08-06T10:00:00.000Z",
          type: "call",
        },
      ]}
      state={{ status: "ready" }}
      labels={{ title: "Activity log" }}
      permissions={{ canCreate: false, canUpdate: false, canDelete: false }}
    />
  );
}
