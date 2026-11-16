import type { OperationalTimelineEvent } from "./types";

export interface OperationalTimelineModel {
  readonly events: readonly OperationalTimelineEvent[];
}

export function createOperationalTimelineModel(
  events: readonly OperationalTimelineEvent[],
): OperationalTimelineModel {
  const normalized = events.map((event) => {
    if (!Number.isFinite(Date.parse(event.occurredAt))) {
      throw new Error(`${event.id} requires a valid occurredAt value`);
    }
    return Object.freeze({ ...event });
  });
  normalized.sort(
    (left, right) =>
      Date.parse(left.occurredAt) - Date.parse(right.occurredAt) ||
      left.id.localeCompare(right.id),
  );
  return Object.freeze({ events: Object.freeze(normalized) });
}
