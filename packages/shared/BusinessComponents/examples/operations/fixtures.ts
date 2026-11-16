import type { BusinessDataState } from "../../contracts";

export interface OperationalExampleProps {
  readonly state?: BusinessDataState;
}

export const exampleState = { status: "ready" } as const;
export const exampleLabels = {
  title: "Operational example",
  description: "Portable supplied operational facts.",
} as const;
export const examplePermissions = {
  canCreate: false,
  canUpdate: false,
  canDelete: false,
} as const;

export const queueExampleProps = {
  items: [
    {
      id: "work-1",
      title: "Review supplied work",
      status: "pending",
      ownerId: "owner-1",
      teamId: "team-1",
    },
  ],
  permissions: examplePermissions,
  labels: exampleLabels,
} as const;

export const timelineExampleProps = {
  events: [
    {
      id: "event-1",
      title: "Recorded event",
      status: "complete",
      occurredAt: "2026-08-06T10:00:00.000Z",
    },
  ],
  permissions: examplePermissions,
  labels: exampleLabels,
} as const;

export const graphExampleProps = {
  nodes: [
    { id: "node-1", label: "First node", status: "active" },
    { id: "node-2", label: "Second node", status: "active" },
  ],
  edges: [
    {
      id: "edge-1",
      sourceId: "node-1",
      targetId: "node-2",
      label: "Supplied relationship",
    },
  ],
  permissions: examplePermissions,
  labels: exampleLabels,
} as const;

export const analyticsExampleProps = {
  metrics: [
    { id: "metric-1", label: "Supplied metric", value: 12, status: "active" },
  ],
  permissions: examplePermissions,
  labels: exampleLabels,
} as const;

export const scheduleExampleProps = {
  entries: [
    {
      id: "entry-1",
      title: "Scheduled work",
      status: "planned",
      start: "2026-08-06T08:00:00.000Z",
      end: "2026-08-06T12:00:00.000Z",
    },
  ],
  permissions: examplePermissions,
  labels: exampleLabels,
} as const;

export const compositeExampleProps = {
  record: {
    id: "record-1",
    title: "Operational record",
    status: "active",
    ownerId: "owner-1",
    fields: [{ id: "summary", label: "Summary", value: "Supplied fact" }],
  },
  permissions: examplePermissions,
  labels: exampleLabels,
} as const;
