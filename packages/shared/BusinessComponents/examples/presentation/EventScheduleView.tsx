import { EventScheduleView } from "../../presentation/EventScheduleView";

export default function EventScheduleViewExample() {
  return (
    <EventScheduleView
      state={{ status: "ready" }}
      labels={{ title: "Agenda", select: "Open event" }}
      items={[
        {
          id: "opening",
          title: "Opening session",
          start: "2026-08-06T09:00:00.000Z",
          end: "2026-08-06T10:00:00.000Z",
          status: "Scheduled",
        },
      ]}
      permissions={{
        canCreate: false,
        canUpdate: false,
        canDelete: false,
        actions: { select: true },
      }}
      onSelect={() => undefined}
    />
  );
}
