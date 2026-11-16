import type { BusinessValue } from "../contracts";
import type { OperationalMetric } from "./types";

export interface OperationalAnalyticsModel {
  readonly metrics: readonly OperationalMetric[];
}

function snapshotBusinessValue(
  value: BusinessValue,
  path: string,
  ancestors: WeakSet<object>,
): BusinessValue {
  if (typeof value === "number") {
    if (!Number.isFinite(value)) {
      throw new Error(`${path} must contain a JSON-safe finite number`);
    }
    return value;
  }
  if (
    value === null ||
    typeof value === "string" ||
    typeof value === "boolean"
  ) {
    return value;
  }
  if (ancestors.has(value)) {
    throw new Error(`${path} must contain a JSON-safe acyclic value`);
  }
  ancestors.add(value);
  try {
    if (Array.isArray(value)) {
      return Object.freeze(
        value.map((item, index) =>
          snapshotBusinessValue(item, `${path}[${index}]`, ancestors),
        ),
      );
    }
    const prototype = Object.getPrototypeOf(value);
    if (prototype !== Object.prototype && prototype !== null) {
      throw new Error(`${path} must contain a JSON-safe plain object`);
    }
    const snapshot: Record<string, BusinessValue> = {};
    for (const [key, item] of Object.entries(value)) {
      snapshot[key] = snapshotBusinessValue(
        item,
        `${path}.${key}`,
        ancestors,
      );
    }
    return Object.freeze(snapshot);
  } finally {
    ancestors.delete(value);
  }
}

export function createOperationalAnalyticsModel(
  metrics: readonly OperationalMetric[],
): OperationalAnalyticsModel {
  return Object.freeze({
    metrics: Object.freeze(
      metrics.map((metric) =>
        Object.freeze({
          ...metric,
          value: snapshotBusinessValue(
            metric.value,
            `${metric.id}.value`,
            new WeakSet(),
          ),
        }),
      ),
    ),
  });
}
