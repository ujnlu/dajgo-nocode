import type { OperationalQueueItem } from "./types";

export interface OperationalQueueModel {
  readonly items: readonly OperationalQueueItem[];
}

export function createOperationalQueueModel(
  items: readonly OperationalQueueItem[],
): OperationalQueueModel {
  return Object.freeze({
    items: Object.freeze(items.map((item) => Object.freeze({ ...item }))),
  });
}
