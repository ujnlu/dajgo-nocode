import type {
  BusinessActions,
  BusinessAppearance,
  BusinessDataState,
  BusinessLabels,
  BusinessPermissions,
  BusinessRecord,
} from "../../contracts";

export type AnalyticsGovernanceSlot =
  | "root"
  | "content"
  | "item"
  | "heading"
  | "status"
  | "metadata"
  | "actions";

export interface AnalyticsGovernanceBaseProps<
  TActions extends object,
  TVariant extends string,
> {
  readonly state: BusinessDataState;
  readonly labels: BusinessLabels;
  readonly permissions: BusinessPermissions<TActions>;
  readonly actions?: BusinessActions<
    BusinessRecord,
    never,
    never,
    TActions
  >;
  readonly appearance?: BusinessAppearance<
    TVariant,
    AnalyticsGovernanceSlot
  >;
}

export interface AnalyticsGovernanceDescriptor {
  readonly name: string;
  readonly category: "enterprise";
  readonly domain: "analytics-records-governance";
  readonly description: string;
  readonly capabilities: readonly string[];
  readonly actions: readonly string[];
  readonly states: readonly [
    "ready",
    "loading",
    "empty",
    "error",
    "permission",
  ];
  readonly variants: readonly string[];
  readonly baseComponents: readonly string[];
  readonly useWhen: readonly string[];
  readonly avoidWhen: readonly string[];
  readonly copyRoot: `enterprise/${string}`;
  readonly example: `examples/enterprise/${string}.tsx`;
}

interface AnalyticsDescriptorInput {
  readonly name: string;
  readonly description: string;
  readonly capabilities: readonly string[];
  readonly actions: readonly string[];
  readonly variants: readonly string[];
  readonly baseComponents: readonly string[];
  readonly useWhen: string;
  readonly avoidWhen: string;
}

export function defineAnalyticsGovernanceDescriptor(
  input: AnalyticsDescriptorInput,
): AnalyticsGovernanceDescriptor {
  return {
    ...input,
    category: "enterprise",
    domain: "analytics-records-governance",
    states: ["ready", "loading", "empty", "error", "permission"],
    useWhen: [input.useWhen],
    avoidWhen: [input.avoidWhen],
    copyRoot: `enterprise/${input.name}`,
    example: `examples/enterprise/${input.name}.tsx`,
  };
}

export interface SuppliedAggregatePoint {
  readonly id: string;
  readonly label: string;
  readonly value: number;
}

export function assertFiniteAggregateSeries<
  TPoint extends SuppliedAggregatePoint,
>(points: readonly TPoint[]): readonly TPoint[] {
  if (points.some(({ value }) => !Number.isFinite(value))) {
    throw new Error("Supplied aggregate values must be finite");
  }
  return [...points];
}

export type JsonPrimitive = string | number | boolean | null;
export type JsonValue =
  | JsonPrimitive
  | readonly JsonValue[]
  | { readonly [key: string]: JsonValue };

function cloneJsonValue(value: unknown, ancestors: WeakSet<object>): JsonValue {
  if (value === null || typeof value === "string" || typeof value === "boolean") {
    return value;
  }
  if (typeof value === "number") {
    if (!Number.isFinite(value)) {
      throw new Error("Snapshot values must be JSON-safe");
    }
    return value;
  }
  if (typeof value !== "object") {
    throw new Error("Snapshot values must be JSON-safe");
  }
  if (ancestors.has(value)) {
    throw new Error("Snapshot values must be JSON-safe and acyclic");
  }
  ancestors.add(value);
  if (Array.isArray(value)) {
    const clone = value.map((item) => cloneJsonValue(item, ancestors));
    ancestors.delete(value);
    return clone;
  }
  const prototype = Object.getPrototypeOf(value);
  if (prototype !== Object.prototype && prototype !== null) {
    throw new Error("Snapshot values must be JSON-safe plain objects");
  }
  const clone = Object.create(null) as Record<string, JsonValue>;
  for (const [key, item] of Object.entries(value)) {
    Object.defineProperty(clone, key, {
      value: cloneJsonValue(item, ancestors),
      enumerable: true,
      configurable: false,
      writable: false,
    });
  }
  ancestors.delete(value);
  return clone;
}

export function cloneJsonSnapshot<T>(value: T): T {
  return cloneJsonValue(value, new WeakSet()) as T;
}

export function hasCompleteAnalyticsAuthority(
  ...facts: readonly unknown[]
): boolean {
  const isComplete = (fact: unknown): boolean => {
    if (typeof fact === "string") {
      return fact.trim().length > 0;
    }
    if (typeof fact === "number") {
      return Number.isFinite(fact);
    }
    if (typeof fact === "boolean" || fact === null) {
      return true;
    }
    if (Array.isArray(fact)) {
      return fact.length > 0 && fact.every(isComplete);
    }
    if (typeof fact !== "object") {
      return false;
    }
    try {
      cloneJsonSnapshot(fact);
      return true;
    } catch {
      return false;
    }
  };
  return facts.length > 0 && facts.every(isComplete);
}

export function isStrictAnalyticsTimestamp(value: string): boolean {
  const match =
    /^(\d{4})-(\d{2})-(\d{2})T(\d{2}):(\d{2}):(\d{2})(?:\.(\d{3}))?Z$/u.exec(
      value,
    );
  if (!match) {
    return false;
  }
  const [, year, month, day, hour, minute, second, milliseconds = "000"] =
    match;
  const instant = new Date(value);
  return (
    Number.isFinite(instant.getTime()) &&
    instant.getUTCFullYear() === Number(year) &&
    instant.getUTCMonth() + 1 === Number(month) &&
    instant.getUTCDate() === Number(day) &&
    instant.getUTCHours() === Number(hour) &&
    instant.getUTCMinutes() === Number(minute) &&
    instant.getUTCSeconds() === Number(second) &&
    instant.getUTCMilliseconds() === Number(milliseconds)
  );
}

export function isValidSuppliedGaugeRange(
  minimum: number,
  maximum: number,
  value: number,
): boolean {
  return (
    Number.isFinite(minimum) &&
    Number.isFinite(maximum) &&
    Number.isFinite(value) &&
    minimum <= maximum &&
    value >= minimum &&
    value <= maximum
  );
}

export interface DeclaredHierarchyRecord {
  readonly id: string;
  readonly label: string;
  readonly parentId?: string;
}

export interface DeclaredHierarchyNode<TRecord extends DeclaredHierarchyRecord> {
  readonly record: TRecord;
  readonly children: readonly DeclaredHierarchyNode<TRecord>[];
}

export function buildDeclaredRecordHierarchy<
  TRecord extends DeclaredHierarchyRecord,
>(records: readonly TRecord[]): {
  readonly roots: readonly DeclaredHierarchyNode<TRecord>[];
  readonly orphans: readonly TRecord[];
} {
  const recordsById = new Map<string, TRecord>();
  for (const record of records) {
    if (recordsById.has(record.id)) {
      throw new Error("Record hierarchy identities must be unique");
    }
    recordsById.set(record.id, record);
  }
  for (const record of records) {
    const visited = new Set([record.id]);
    let parentId = record.parentId;
    while (parentId && recordsById.has(parentId)) {
      if (visited.has(parentId)) {
        throw new Error("Record hierarchy must be acyclic");
      }
      visited.add(parentId);
      parentId = recordsById.get(parentId)?.parentId;
    }
  }
  const childrenByParent = new Map<string, TRecord[]>();
  for (const record of records) {
    if (record.parentId && recordsById.has(record.parentId)) {
      const siblings = childrenByParent.get(record.parentId) ?? [];
      siblings.push(record);
      childrenByParent.set(record.parentId, siblings);
    }
  }
  const toNode = (record: TRecord): DeclaredHierarchyNode<TRecord> => ({
    record,
    children: (childrenByParent.get(record.id) ?? []).map(toNode),
  });
  return {
    roots: records
      .filter((record) => record.parentId === undefined)
      .map(toNode),
    orphans: records.filter(
      (record) =>
        record.parentId !== undefined && !recordsById.has(record.parentId),
    ),
  };
}

export interface ExplicitFieldChange {
  readonly fieldId: string;
  readonly before: JsonValue;
  readonly after: JsonValue;
}

export function compileExplicitFieldChanges(
  changes: readonly ExplicitFieldChange[],
): readonly ExplicitFieldChange[] {
  const fieldIds = new Set<string>();
  return changes.map((change) => {
    if (fieldIds.has(change.fieldId)) {
      throw new Error("Field changes must identify unique fields");
    }
    fieldIds.add(change.fieldId);
    const before = cloneJsonSnapshot(change.before);
    const after = cloneJsonSnapshot(change.after);
    if (JSON.stringify(before) === JSON.stringify(after)) {
      throw new Error("Field changes require different before and after facts");
    }
    return { fieldId: change.fieldId, before, after };
  });
}

export interface DeclaredGroup {
  readonly id: string;
  readonly label: string;
}

export interface DeclaredGroupedRecord {
  readonly id: string;
  readonly groupId: string;
}

export function partitionDeclaredGroups<
  TRecord extends DeclaredGroupedRecord,
>(
  groups: readonly DeclaredGroup[],
  records: readonly TRecord[],
): {
  readonly groups: readonly (DeclaredGroup & {
    readonly records: readonly TRecord[];
  })[];
  readonly ungrouped: readonly TRecord[];
} {
  const groupIds = new Set(groups.map(({ id }) => id));
  return {
    groups: groups.map((group) => ({
      ...group,
      records: records.filter(({ groupId }) => groupId === group.id),
    })),
    ungrouped: records.filter(({ groupId }) => !groupIds.has(groupId)),
  };
}

export function resolveAnalyticsAppearanceClassName(
  appearance:
    | BusinessAppearance<string, AnalyticsGovernanceSlot>
    | undefined,
  baseClassName = "flex flex-col gap-4",
): string {
  const density =
    appearance?.density === "compact"
      ? "analytics-density-compact gap-2 p-3"
      : appearance?.density === "spacious"
        ? "analytics-density-spacious gap-8 p-8"
        : "analytics-density-comfortable gap-4 p-4";
  const surface =
    appearance?.surface === "outlined"
      ? "analytics-surface-outlined border bg-background"
      : appearance?.surface === "elevated"
        ? "analytics-surface-elevated border bg-card shadow-sm"
        : "analytics-surface-flat bg-transparent";
  const radius =
    appearance?.radius === "small"
      ? "rounded-sm"
      : appearance?.radius === "large"
        ? "rounded-xl"
        : appearance?.radius === "none"
          ? "rounded-none"
          : "rounded-md";
  const emphasis =
    appearance?.emphasis === "action"
      ? "ring-2 ring-primary/20"
      : appearance?.emphasis === "status"
        ? "ring-1 ring-border"
        : "text-foreground";
  const mobile =
    appearance?.mobilePresentation === "cards"
      ? "max-sm:grid max-sm:grid-cols-1"
      : appearance?.mobilePresentation === "drill-in"
        ? "max-sm:flex max-sm:overflow-x-auto"
        : "max-sm:flex max-sm:flex-col";
  return [
    baseClassName,
    density,
    surface,
    radius,
    emphasis,
    mobile,
    appearance?.classNames?.root,
    appearance?.classNames?.content,
    appearance?.classNames?.item,
    appearance?.classNames?.heading,
    appearance?.classNames?.status,
    appearance?.classNames?.metadata,
    appearance?.classNames?.actions,
  ]
    .filter(Boolean)
    .join(" ");
}
