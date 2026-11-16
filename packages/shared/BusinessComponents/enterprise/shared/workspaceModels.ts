import type {
  BusinessActions,
  BusinessAppearance,
  BusinessDataState,
  BusinessLabels,
  BusinessPermissions,
  BusinessRecord,
} from "../../contracts";

export type EnterpriseWorkspaceSlot =
  | "root"
  | "content"
  | "item"
  | "navigation"
  | "status"
  | "input"
  | "actions";

export interface EnterpriseWorkspaceBaseProps<
  TActions extends object,
  TVariant extends string,
> {
  readonly state: BusinessDataState;
  readonly labels: BusinessLabels;
  readonly permissions: BusinessPermissions<TActions>;
  readonly actions?: BusinessActions<BusinessRecord, never, never, TActions>;
  readonly appearance?: BusinessAppearance<TVariant, EnterpriseWorkspaceSlot>;
}

export interface EnterpriseWorkspaceDescriptor<
  TName extends string = string,
  TActions extends object = Record<string, never>,
> {
  readonly name: TName;
  readonly category: "enterprise";
  readonly domain: "workspace-project-collaboration";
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

interface DescriptorInput<TName extends string, TActions extends object> {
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

export function defineEnterpriseWorkspaceDescriptor<
  TActions extends object,
  const TName extends string = string,
>(
  input: DescriptorInput<TName, TActions>,
): EnterpriseWorkspaceDescriptor<TName, TActions> {
  return {
    ...input,
    category: "enterprise",
    domain: "workspace-project-collaboration",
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

function cloneJsonSafe(value: unknown, ancestors: Set<object>): SnapshotResult {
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
  const target: unknown[] | Record<string, unknown> = Array.isArray(value)
    ? []
    : Object.create(null);
  const collectionIds = Array.isArray(value) ? new Set<string>() : undefined;
  if (!Array.isArray(value) && Object.getPrototypeOf(value) !== Object.prototype) {
    ancestors.delete(value);
    return { valid: false };
  }
  for (const [key, item] of Object.entries(value)) {
    const snapshot = cloneJsonSafe(item, ancestors);
    if (!snapshot.valid) {
      ancestors.delete(value);
      return snapshot;
    }
    if (
      (key === "id" || key.endsWith("Id")) &&
      (typeof snapshot.value !== "string" || snapshot.value.trim().length === 0)
    ) {
      ancestors.delete(value);
      return { valid: false };
    }
    if (
      (key === "revision" || key.endsWith("Revision")) &&
      (typeof snapshot.value !== "number" ||
        !Number.isInteger(snapshot.value) ||
        snapshot.value < 0)
    ) {
      ancestors.delete(value);
      return { valid: false };
    }
    if (Array.isArray(target)) {
      if (
        typeof snapshot.value === "object" &&
        snapshot.value !== null &&
        Object.hasOwn(snapshot.value, "id")
      ) {
        const id = (snapshot.value as Readonly<Record<string, unknown>>).id;
        if (
          typeof id !== "string" ||
          collectionIds?.has(id) === true
        ) {
          ancestors.delete(value);
          return { valid: false };
        }
        collectionIds?.add(id);
      }
      target.push(snapshot.value);
    } else {
      Object.defineProperty(target, key, {
        value: snapshot.value,
        enumerable: true,
        configurable: false,
        writable: false,
      });
    }
  }
  ancestors.delete(value);
  return { valid: true, value: Object.freeze(target) };
}

export function snapshotWorkspaceFact<T>(value: T): T | undefined {
  const snapshot = cloneJsonSafe(value, new Set());
  return snapshot.valid ? (snapshot.value as T) : undefined;
}

export function snapshotReadyWorkspaceFacts<T>(
  state: BusinessDataState,
  value: T,
  fallback: T,
): T {
  if (state.status !== "ready") return fallback;
  const snapshot = snapshotWorkspaceFact(value);
  if (snapshot === undefined) return fallback;
  if (
    Array.isArray(snapshot) &&
    !snapshot.every(
      (item) =>
        typeof item === "object" &&
        item !== null &&
        !Array.isArray(item) &&
        Object.hasOwn(item, "id") &&
        isNonEmptyWorkspaceString(
          (item as Readonly<Record<string, unknown>>).id,
        ),
    )
  ) {
    return fallback;
  }
  return snapshot;
}

const strictIsoTimestamp =
  /^(\d{4})-(\d{2})-(\d{2})T(\d{2}):(\d{2}):(\d{2})(?:\.\d{1,3})?(?:Z|[+-](\d{2}):(\d{2}))$/u;

export function isStrictWorkspaceTimestamp(value: string): boolean {
  const match = strictIsoTimestamp.exec(value);
  if (!match) return false;
  const year = Number(match[1]);
  const month = Number(match[2]);
  const day = Number(match[3]);
  const hour = Number(match[4]);
  const minute = Number(match[5]);
  const second = Number(match[6]);
  const offsetHour = match[7] === undefined ? 0 : Number(match[7]);
  const offsetMinute = match[8] === undefined ? 0 : Number(match[8]);
  const daysInMonth =
    month >= 1 && month <= 12
      ? new Date(Date.UTC(year, month, 0)).getUTCDate()
      : 0;
  return (
    day >= 1 &&
    day <= daysInMonth &&
    hour <= 23 &&
    minute <= 59 &&
    second <= 59 &&
    offsetHour <= 23 &&
    offsetMinute <= 59 &&
    Number.isFinite(Date.parse(value))
  );
}

export function isValidWorkspaceTimeRange(start: string, end: string): boolean {
  return (
    isStrictWorkspaceTimestamp(start) &&
    isStrictWorkspaceTimestamp(end) &&
    Date.parse(end) > Date.parse(start)
  );
}

export function isFiniteNonNegative(value: number): boolean {
  return Number.isFinite(value) && value >= 0;
}

export function isNonEmptyWorkspaceString(value: unknown): value is string {
  return typeof value === "string" && value.trim().length > 0;
}

export function isOptionalWorkspaceString(
  value: unknown,
): value is string | undefined {
  return value === undefined || isNonEmptyWorkspaceString(value);
}

const densityClasses = {
  compact: "gap-2 p-2",
  comfortable: "gap-4 p-4",
  spacious: "gap-6 p-6",
} as const;
const surfaceClasses = {
  flat: "bg-transparent",
  outlined: "border bg-background",
  elevated: "border bg-card shadow-sm",
} as const;
const radiusClasses = {
  none: "rounded-none",
  small: "rounded-sm",
  medium: "rounded-md",
  large: "rounded-xl",
} as const;

export function resolveWorkspaceAppearanceClassName(
  appearance:
    | BusinessAppearance<string, EnterpriseWorkspaceSlot>
    | undefined,
  variantClasses: string,
): string {
  return [
    variantClasses,
    densityClasses[appearance?.density ?? "comfortable"],
    surfaceClasses[appearance?.surface ?? "flat"],
    radiusClasses[appearance?.radius ?? "medium"],
    appearance?.mobilePresentation === "cards"
      ? "max-sm:grid max-sm:grid-cols-1"
      : appearance?.mobilePresentation === "drill-in"
        ? "max-sm:block max-sm:[&>[data-item]]:not(:first-child):hidden"
        : "max-sm:flex max-sm:flex-col",
    appearance?.classNames?.root,
  ]
    .filter(Boolean)
    .join(" ");
}

export function resolveWorkspaceSlotClassName(
  appearance:
    | BusinessAppearance<string, EnterpriseWorkspaceSlot>
    | undefined,
  slot: EnterpriseWorkspaceSlot,
  fallback: string,
): string {
  return [fallback, appearance?.classNames?.[slot]].filter(Boolean).join(" ");
}
