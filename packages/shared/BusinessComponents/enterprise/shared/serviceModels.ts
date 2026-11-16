import type {
  BusinessActions,
  BusinessAppearance,
  BusinessDataState,
  BusinessLabels,
  BusinessPermissions,
  BusinessRecord,
} from "../../contracts";

export type EnterpriseServiceSlot =
  | "root"
  | "content"
  | "item"
  | "heading"
  | "status"
  | "metadata"
  | "actions";

export interface EnterpriseServiceBaseProps<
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
  readonly appearance?: BusinessAppearance<TVariant, EnterpriseServiceSlot>;
}

export interface EnterpriseServiceDescriptor<
  TName extends string = string,
  TActions extends object = Record<string, never>,
> {
  readonly name: TName;
  readonly category: "enterprise";
  readonly domain: "service-process";
  readonly description: string;
  readonly capabilities: readonly string[];
  readonly actions: readonly (keyof TActions & string)[];
  readonly requiredInputs: readonly string[];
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

interface ServiceDescriptorInput<
  TName extends string,
  TActions extends object,
> {
  readonly name: TName;
  readonly description: string;
  readonly capabilities: readonly string[];
  readonly actions: readonly (keyof TActions & string)[];
  readonly requiredInputs: readonly string[];
  readonly variants: readonly string[];
  readonly baseComponents: readonly string[];
  readonly useWhen: string;
  readonly avoidWhen: string;
}

export function defineEnterpriseServiceDescriptor<
  TActions extends object,
  const TName extends string = string,
>(
  input: ServiceDescriptorInput<TName, TActions>,
): EnterpriseServiceDescriptor<TName, TActions> {
  return {
    ...input,
    category: "enterprise",
    domain: "service-process",
    states: ["ready", "loading", "empty", "error", "permission"],
    requiredInputs: [
      "state",
      "labels",
      "permissions",
      ...input.requiredInputs,
    ],
    useWhen: [input.useWhen],
    avoidWhen: [input.avoidWhen],
    copyRoot: `enterprise/${input.name}`,
    example: `examples/enterprise/${input.name}.tsx`,
  };
}

interface ValidSnapshot {
  readonly valid: true;
  readonly value: unknown;
}

interface InvalidSnapshot {
  readonly valid: false;
}

type SnapshotResult = ValidSnapshot | InvalidSnapshot;

function cloneJsonSafeValue(
  value: unknown,
  ancestors: Set<object>,
): SnapshotResult {
  if (
    value === null ||
    typeof value === "string" ||
    typeof value === "boolean"
  ) {
    return { valid: true, value };
  }
  if (typeof value === "number") {
    return Number.isFinite(value)
      ? { valid: true, value }
      : { valid: false };
  }
  if (typeof value !== "object" || ancestors.has(value)) {
    return { valid: false };
  }

  ancestors.add(value);
  if (Array.isArray(value)) {
    const result: unknown[] = [];
    const collectionIds = new Set<string>();
    for (const item of value) {
      const snapshot = cloneJsonSafeValue(item, ancestors);
      if (!snapshot.valid) {
        ancestors.delete(value);
        return snapshot;
      }
      if (
        typeof snapshot.value === "object" &&
        snapshot.value !== null &&
        Object.hasOwn(snapshot.value, "id")
      ) {
        const id = (snapshot.value as Readonly<Record<string, unknown>>).id;
        if (typeof id !== "string" || collectionIds.has(id)) {
          ancestors.delete(value);
          return { valid: false };
        }
        collectionIds.add(id);
      }
      result.push(snapshot.value);
    }
    ancestors.delete(value);
    return { valid: true, value: Object.freeze(result) };
  }

  const prototype = Object.getPrototypeOf(value);
  if (prototype !== Object.prototype && prototype !== null) {
    ancestors.delete(value);
    return { valid: false };
  }
  const result = Object.create(null) as Record<string, unknown>;
  for (const [key, item] of Object.entries(value)) {
    const snapshot = cloneJsonSafeValue(item, ancestors);
    if (!snapshot.valid) {
      ancestors.delete(value);
      return snapshot;
    }
    if (
      (key === "id" || key.endsWith("Id")) &&
      (typeof snapshot.value !== "string" ||
        snapshot.value.trim().length === 0)
    ) {
      ancestors.delete(value);
      return { valid: false };
    }
    if (
      (key === "status" ||
        key.endsWith("Status") ||
        key === "state" ||
        key.endsWith("State") ||
        key === "scope" ||
        key.endsWith("Scope") ||
        key === "result" ||
        key === "reason" ||
        key === "purpose") &&
      (typeof snapshot.value !== "string" ||
        snapshot.value.trim().length === 0)
    ) {
      ancestors.delete(value);
      return { valid: false };
    }
    if (
      (key === "revision" || key.endsWith("Revision")) &&
      !(
        (typeof snapshot.value === "number" &&
          Number.isInteger(snapshot.value) &&
          snapshot.value >= 0) ||
        (typeof snapshot.value === "string" &&
          snapshot.value.trim().length > 0)
      )
    ) {
      ancestors.delete(value);
      return { valid: false };
    }
    Object.defineProperty(result, key, {
      value: snapshot.value,
      enumerable: true,
      configurable: false,
      writable: false,
    });
  }
  ancestors.delete(value);
  return { valid: true, value: Object.freeze(result) };
}

export function snapshotServiceFact<T>(value: T): T | undefined {
  const snapshot = cloneJsonSafeValue(value, new Set());
  return snapshot.valid ? (snapshot.value as T) : undefined;
}

export function isSuppliedServiceIdentifier(value: string): boolean {
  return value.trim().length > 0;
}

export function snapshotReadyServiceFacts<T>(
  state: BusinessDataState,
  value: T,
  fallback: T,
): T {
  return state.status === "ready"
    ? (snapshotServiceFact(value) ?? fallback)
    : fallback;
}

export function displayServiceValue(value: unknown): string | undefined {
  const snapshot = snapshotServiceFact(value);
  if (snapshot === undefined) return undefined;
  return typeof snapshot === "object"
    ? JSON.stringify(snapshot)
    : String(snapshot);
}

export interface DeclaredQueueLane {
  readonly id: string;
  readonly label: string;
}

export interface DeclaredQueueItem {
  readonly id: string;
  readonly laneId: string;
}

export function buildDeclaredQueue<TItem extends DeclaredQueueItem>(
  lanes: readonly DeclaredQueueLane[],
  items: readonly TItem[],
) {
  const safeLanes = snapshotServiceFact(lanes);
  if (safeLanes === undefined) {
    return { lanes: [], unmatched: [] };
  }
  const safeItems = snapshotServiceFact(items) ?? [];
  const laneIds = new Set(safeLanes.map(({ id }) => id));
  return {
    lanes: safeLanes.map((lane) => ({
      ...lane,
      items: safeItems.filter(({ laneId }) => laneId === lane.id),
    })),
    unmatched: safeItems.filter(({ laneId }) => !laneIds.has(laneId)),
  };
}

export interface DeclaredChronologyItem {
  readonly id: string;
  readonly occurredAt: string;
}

export function sortDeclaredChronology<TItem extends DeclaredChronologyItem>(
  items: readonly TItem[],
): readonly TItem[] {
  const snapshot = snapshotServiceFact(items);
  if (
    snapshot === undefined ||
    snapshot.some((item) => !isStrictIsoTimestamp(item.occurredAt))
  ) {
    return [];
  }
  return [...snapshot].sort(
    (left, right) =>
      Date.parse(left.occurredAt) - Date.parse(right.occurredAt),
  );
}

const strictIsoTimestampPattern =
  /^(\d{4})-(\d{2})-(\d{2})T(\d{2}):(\d{2}):(\d{2})(?:\.\d{1,3})?(?:Z|[+-](\d{2}):(\d{2}))$/u;
const strictIsoDatePattern = /^(\d{4})-(\d{2})-(\d{2})$/u;

function isValidCalendarDate(
  year: number,
  month: number,
  day: number,
): boolean {
  if (month < 1 || month > 12 || day < 1) return false;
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
  return daysInMonth !== undefined && day <= daysInMonth;
}

export function isStrictIsoDate(value: string): boolean {
  const match = strictIsoDatePattern.exec(value);
  if (!match) return false;
  return isValidCalendarDate(
    Number(match[1]),
    Number(match[2]),
    Number(match[3]),
  );
}

export function isStrictIsoTimestamp(value: string): boolean {
  const match = strictIsoTimestampPattern.exec(value);
  if (!match) return false;
  const year = Number(match[1]);
  const month = Number(match[2]);
  const day = Number(match[3]);
  const hour = Number(match[4]);
  const minute = Number(match[5]);
  const second = Number(match[6]);
  const offsetHour = match[7] === undefined ? 0 : Number(match[7]);
  const offsetMinute = match[8] === undefined ? 0 : Number(match[8]);
  return (
    isValidCalendarDate(year, month, day) &&
    hour <= 23 &&
    minute <= 59 &&
    second <= 59 &&
    offsetHour <= 23 &&
    offsetMinute <= 59 &&
    Number.isFinite(Date.parse(value))
  );
}

export function isStrictServiceTemporalValue(value: string): boolean {
  return isStrictIsoDate(value) || isStrictIsoTimestamp(value);
}

export function isValidServiceTimeRange(
  start: string,
  end: string,
): boolean {
  return (
    isStrictIsoTimestamp(start) &&
    isStrictIsoTimestamp(end) &&
    Date.parse(end) > Date.parse(start)
  );
}

export interface ScheduleCandidate {
  readonly proposedStart?: string;
  readonly proposedEnd?: string;
}

export function isValidScheduleCandidate(
  candidate: ScheduleCandidate,
): candidate is Required<ScheduleCandidate> {
  if (
    candidate.proposedStart === undefined ||
    candidate.proposedEnd === undefined
  ) {
    return false;
  }
  return isValidServiceTimeRange(
    candidate.proposedStart,
    candidate.proposedEnd,
  );
}

export interface ChecklistFact {
  readonly required: boolean;
  readonly status: string;
}

export function isChecklistComplete(
  items: readonly ChecklistFact[],
): boolean {
  return items.every((item) => !item.required || item.status === "complete");
}

export function resolveServiceAppearanceClassName(
  appearance:
    | BusinessAppearance<string, EnterpriseServiceSlot>
    | undefined,
  baseClassName = "flex flex-col gap-4",
): string {
  const density =
    appearance?.density === "compact"
      ? "business-density-compact gap-3 p-3"
      : appearance?.density === "spacious"
        ? "business-density-spacious gap-8 p-8"
        : "business-density-comfortable gap-4 p-4";
  const surface =
    appearance?.surface === "outlined"
      ? "business-surface-outlined border bg-background"
      : appearance?.surface === "elevated"
        ? "business-surface-elevated border bg-card"
        : "business-surface-flat bg-transparent";
  const radius =
    appearance?.radius === "small"
      ? "business-radius-small rounded-sm"
      : appearance?.radius === "large"
        ? "business-radius-large rounded-xl"
        : appearance?.radius === "none"
          ? "business-radius-none rounded-none"
          : "business-radius-medium rounded-md";
  const elevation =
    appearance?.elevation === "subtle"
      ? "business-elevation-subtle shadow-sm"
      : appearance?.elevation === "overlay"
        ? "business-elevation-overlay shadow-lg"
        : "business-elevation-none shadow-none";
  const emphasis =
    appearance?.emphasis === "action"
      ? "business-emphasis-action ring-2 ring-primary/20"
      : appearance?.emphasis === "status"
        ? "business-emphasis-status ring-1 ring-border"
        : appearance?.emphasis === "media"
          ? "business-emphasis-media overflow-hidden"
          : "business-emphasis-content text-foreground";
  const detail =
    appearance?.detailPresentation === "sheet"
      ? "business-detail-sheet border-l pl-4"
      : appearance?.detailPresentation === "dialog"
        ? "business-detail-dialog mx-auto max-w-2xl"
        : appearance?.detailPresentation === "page"
          ? "business-detail-page w-full"
          : "business-detail-inline relative";
  const mobile =
    appearance?.mobilePresentation === "cards"
      ? "business-mobile-cards max-sm:grid max-sm:grid-cols-1"
      : appearance?.mobilePresentation === "drill-in"
        ? "business-mobile-drill-in max-sm:flex max-sm:overflow-x-auto max-sm:snap-x"
        : "business-mobile-stack max-sm:flex max-sm:flex-col";
  const imageTreatment =
    appearance?.imageTreatment === "cover"
      ? "business-image-cover object-cover bg-cover"
      : appearance?.imageTreatment === "contain"
        ? "business-image-contain object-contain bg-contain"
        : appearance?.imageTreatment === "background"
          ? "business-image-background bg-center bg-no-repeat"
          : "business-image-none";

  return [
    baseClassName,
    density,
    surface,
    radius,
    elevation,
    emphasis,
    detail,
    mobile,
    imageTreatment,
  ]
    .filter(Boolean)
    .join(" ");
}

export function resolveServiceVariantClassName(variant: string): string {
  switch (variant) {
    case "compact":
      return "grid gap-2 sm:grid-cols-2";
    case "horizontal":
      return "grid auto-cols-fr grid-flow-col gap-4 overflow-x-auto";
    case "vertical":
      return "grid grid-cols-1 gap-3";
    case "timeline":
      return "grid gap-4 border-l pl-4";
    case "lanes":
      return "grid auto-cols-[minmax(16rem,1fr)] grid-flow-col gap-4 overflow-x-auto";
    case "board":
      return "grid gap-4 md:grid-cols-2 xl:grid-cols-3";
    case "cards":
      return "grid gap-4 sm:grid-cols-2";
    case "agenda":
      return "grid gap-3 divide-y";
    case "meters":
      return "grid gap-5 lg:grid-cols-2";
    case "facts":
      return "grid gap-4 md:grid-cols-2";
    case "evidence":
      return "grid gap-4 lg:grid-cols-2";
    case "checklist":
      return "grid gap-3";
    case "console":
      return "grid gap-2 font-mono";
    case "queue":
      return "grid gap-3";
    case "list":
      return "grid gap-2";
    default:
      return "grid gap-4";
  }
}

export function resolveServiceSlotClassName(
  appearance:
    | BusinessAppearance<string, EnterpriseServiceSlot>
    | undefined,
  slot: EnterpriseServiceSlot,
  baseClassName = "",
): string {
  return [baseClassName, appearance?.classNames?.[slot]]
    .filter(Boolean)
    .join(" ");
}
