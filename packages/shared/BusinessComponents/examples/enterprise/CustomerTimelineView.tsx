import { CustomerTimelineView } from "../../enterprise/CustomerTimelineView";

export function CustomerTimelineViewExample() {
  return (
    <CustomerTimelineView
      customerId="customer-1"
      events={[
        {
          id: "event-1",
          title: "Renewal review",
          occurredAt: "2026-08-06T10:00:00.000Z",
          status: "complete",
        },
      ]}
      state={{ status: "ready" }}
      labels={{ title: "Customer timeline" }}
      permissions={{ canCreate: false, canUpdate: false, canDelete: false }}
    />
  );
}
