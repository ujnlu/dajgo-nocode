import type { OperationalScheduleEntry } from "./types";

const isoTimestampPattern =
  /^(\d{4})-(\d{2})-(\d{2})T\d{2}:\d{2}:\d{2}(?:\.\d+)?(?:Z|[+-]\d{2}:\d{2})$/u;

export interface OperationalScheduleModel {
  readonly entries: readonly OperationalScheduleEntry[];
}

function assertValidTimestamp(
  value: string,
  field: string,
  entryId: string,
): number {
  const match = isoTimestampPattern.exec(value);
  const timestamp = Date.parse(value);
  if (match === null || !Number.isFinite(timestamp)) {
    throw new Error(`${entryId} requires a valid ${field} value`);
  }
  const year = Number(match[1]);
  const month = Number(match[2]);
  const day = Number(match[3]);
  const isLeapYear =
    year % 4 === 0 && (year % 100 !== 0 || year % 400 === 0);
  const daysInMonth = [
    31,
    isLeapYear ? 29 : 28,
    31,
    30,
    31,
    30,
    31,
    31,
    30,
    31,
    30,
    31,
  ][month - 1];
  if (daysInMonth === undefined || day < 1 || day > daysInMonth) {
    throw new Error(`${entryId} requires a valid ${field} value`);
  }
  return timestamp;
}

export function createOperationalScheduleModel(
  entries: readonly OperationalScheduleEntry[],
): OperationalScheduleModel {
  const normalized = entries.map((entry) => {
    const start = assertValidTimestamp(entry.start, "start", entry.id);
    const end = assertValidTimestamp(entry.end, "end", entry.id);
    if (end <= start) {
      throw new Error(`${entry.id} end must be after start`);
    }
    if (
      (entry.proposedStart === undefined) !==
      (entry.proposedEnd === undefined)
    ) {
      throw new Error(
        `${entry.id} proposedStart and proposedEnd must be supplied together`,
      );
    }
    if (
      entry.proposedStart !== undefined &&
      entry.proposedEnd !== undefined
    ) {
      const proposedStart = assertValidTimestamp(
        entry.proposedStart,
        "proposedStart",
        entry.id,
      );
      const proposedEnd = assertValidTimestamp(
        entry.proposedEnd,
        "proposedEnd",
        entry.id,
      );
      if (proposedEnd <= proposedStart) {
        throw new Error(
          `${entry.id} proposedEnd must be after proposedStart`,
        );
      }
    }
    return Object.freeze({ ...entry });
  });
  normalized.sort(
    (left, right) =>
      Date.parse(left.start) - Date.parse(right.start) ||
      left.id.localeCompare(right.id),
  );
  return Object.freeze({ entries: Object.freeze(normalized) });
}
