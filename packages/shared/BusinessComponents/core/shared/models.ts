import type {
  BusinessRecord,
  BusinessValue,
  DeepReadonly,
} from "../../contracts";

export interface CoreFieldProjection {
  readonly key: string;
  readonly label: string;
  readonly value: BusinessValue | undefined;
}

export interface CoreFieldDefinition {
  readonly key: string;
  readonly label: string;
  readonly description?: string;
}

// A record reaches a component from two places. The compiled contract runtime builds
// every one of them through `toBusinessRecords`, so `values` is always there. An
// authored page builds its own, and the compiler stops checking the moment one is cast
// -- `Type '{ id: string; values: unknown; }[]' is not assignable to 'BusinessRecord[]'`
// is a repair away from `as BusinessRecord[]`, which typechecks and ships. The first
// `record.values[field]` read of that record threw, and a throw inside a render is the
// whole product replaced by an error page, not one wrong column. The row still carries
// the fields the page meant to show, so project them the way the runtime does -- same
// metadata exclusions, so the same row renders the same columns whichever side built it.
const RECORD_METADATA_KEYS = new Set([
  "id",
  "version",
  "createdAt",
  "updatedAt",
  "_ownerId",
  "_tenantId",
]);

function hasValuesBag(record: unknown): boolean {
  const values = (record as { values?: unknown } | null | undefined)?.values;
  return typeof values === "object" && values !== null;
}

export function coreRecordValues(
  record: unknown,
): Readonly<Record<string, BusinessValue>> {
  if (hasValuesBag(record)) {
    return (record as { values: Readonly<Record<string, BusinessValue>> }).values;
  }
  if (typeof record !== "object" || record === null) return {};
  return Object.fromEntries(
    Object.entries(record as Record<string, BusinessValue>).filter(
      // `values` is only reachable here when it held something that is not a bag --
      // undefined past a cast, a scalar -- so it is the defect, never a field to show.
      ([key]) => key !== "values" && !RECORD_METADATA_KEYS.has(key),
    ),
  );
}

// A well-formed list is returned as it arrived -- same array, same records -- so the
// projection costs one predicate per render and changes nothing for the compiled path.
// The list type passes through untouched: every component narrows `records` its own way
// (`AdminRecord<ProfileValues>`, `DeepReadonly<TRecord>`, a plain `BusinessRecord[]`),
// and a projection that renamed any of those would be a compile error in the component
// rather than a repair of its crash.
export function coreRecords<TRecords extends readonly unknown[]>(
  records: TRecords,
): TRecords {
  // `records={query.data}` past a cast is undefined until the first response lands, and
  // `undefined.every` reads the same on screen as any other throw: no product at all.
  if (!Array.isArray(records)) return [] as unknown as TRecords;
  if (records.every((record) => hasValuesBag(record))) return records;
  return records.map((record, index) =>
    hasValuesBag(record)
      ? record
      : {
          id: String((record as { id?: unknown } | null | undefined)?.id ?? index),
          values: coreRecordValues(record),
        },
  ) as unknown as TRecords;
}

export function formatCoreValue(value: BusinessValue | undefined): string {
  if (value === undefined || value === null || value === "") {
    return "—";
  }
  if (Array.isArray(value)) {
    return value.map((item) => formatCoreValue(item)).join(", ");
  }
  if (typeof value === "object") {
    return JSON.stringify(value);
  }
  if (typeof value === "boolean") {
    return value ? "Yes" : "No";
  }
  return String(value);
}

export function projectRecordFields<TRecord extends BusinessRecord>(
  record: DeepReadonly<TRecord>,
  fields: readonly CoreFieldDefinition[],
  optionLabels?: Readonly<Record<string, Readonly<Record<string, string>>>>,
): readonly CoreFieldProjection[] {
  const values = coreRecordValues(record);
  return fields.map((field) => ({
    key: field.key,
    label: field.label,
    value: projectOptionValue(values[field.key], optionLabels?.[field.key]),
  }));
}

function projectOptionValue(
  value: BusinessValue | undefined,
  labels?: Readonly<Record<string, string>>,
): BusinessValue | undefined {
  if (!labels) return value;
  if (Array.isArray(value)) {
    return value.map(item => labels[String(item)] ?? item);
  }
  return value === undefined ? value : (labels[String(value)] ?? value);
}

export function groupRecordsByField<TRecord extends BusinessRecord>(
  records: readonly DeepReadonly<TRecord>[],
  field: string,
): ReadonlyMap<string, readonly DeepReadonly<TRecord>[]> {
  const groups = new Map<string, DeepReadonly<TRecord>[]>();
  for (const record of records) {
    const key = formatCoreValue(coreRecordValues(record)[field]);
    const group = groups.get(key) ?? [];
    group.push(record);
    groups.set(key, group);
  }
  return groups;
}

export function sortRecordsByField<TRecord extends BusinessRecord>(
  records: readonly DeepReadonly<TRecord>[],
  field: string,
  direction: "asc" | "desc" = "asc",
): readonly DeepReadonly<TRecord>[] {
  const factor = direction === "asc" ? 1 : -1;
  return [...records].sort((left, right) =>
    formatCoreValue(coreRecordValues(left)[field]).localeCompare(
      formatCoreValue(coreRecordValues(right)[field]),
      undefined,
      { numeric: true },
    ) * factor,
  );
}

export function recordTitle<TRecord extends BusinessRecord>(
  record: DeepReadonly<TRecord>,
  titleField: string,
): string {
  return formatCoreValue(coreRecordValues(record)[titleField]);
}
