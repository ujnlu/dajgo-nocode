import type {
  BusinessActions,
  BusinessAppearance,
  BusinessDataState,
  BusinessLabels,
  BusinessPermissions,
  BusinessRecord,
} from "../../contracts";

export type AIEnhancementSlot =
  | "root"
  | "content"
  | "item"
  | "metadata"
  | "input"
  | "actions";

export type AIEnhancementAppearance = BusinessAppearance<
  "preview" | "compact",
  AIEnhancementSlot
>;

export interface AIProvenance {
  readonly sourceIds: readonly string[];
}

export interface AISuppliedArtifact {
  readonly id: string;
  readonly status: "draft" | "ready" | "accepted" | "rejected";
  readonly confidence: number;
  readonly revision: string;
  readonly provenance: AIProvenance;
}

export interface AIEnhancementBaseProps<TActions extends object> {
  readonly state: BusinessDataState;
  readonly labels: BusinessLabels;
  readonly permissions: BusinessPermissions<TActions>;
  readonly actions?: BusinessActions<
    BusinessRecord,
    never,
    never,
    TActions
  >;
  readonly appearance?: AIEnhancementAppearance;
}

export interface AIEnhancementDescriptor<
  TName extends string = string,
  TActions extends object = Record<string, never>,
> {
  readonly name: TName;
  readonly category: "enterprise";
  readonly domain: "ai-enhancement";
  readonly description: string;
  readonly capabilities: readonly string[];
  readonly actions: readonly (keyof TActions & string)[];
  readonly requiredInputs: readonly string[];
  readonly variants: readonly ["preview", "compact"];
  readonly states: readonly [
    "ready",
    "loading",
    "empty",
    "error",
    "permission",
  ];
  readonly baseComponents: readonly string[];
  readonly useWhen: readonly string[];
  readonly avoidWhen: readonly string[];
  readonly copyRoot: `enterprise/${TName}`;
  readonly example: `examples/enterprise/${TName}.tsx`;
}

interface DescriptorInput<TName extends string, TActions extends object> {
  readonly name: TName;
  readonly description: string;
  readonly capabilities: readonly string[];
  readonly actions: readonly (keyof TActions & string)[];
  readonly requiredInputs: readonly string[];
  readonly baseComponents: readonly string[];
  readonly useWhen: string;
  readonly avoidWhen: string;
}

export function defineAIEnhancementDescriptor<
  TActions extends object,
  const TName extends string = string,
>(
  input: DescriptorInput<TName, TActions>,
): AIEnhancementDescriptor<TName, TActions> {
  return {
    ...input,
    category: "enterprise",
    domain: "ai-enhancement",
    requiredInputs: [
      "state",
      "labels",
      "permissions",
      ...input.requiredInputs,
    ],
    variants: ["preview", "compact"],
    states: ["ready", "loading", "empty", "error", "permission"],
    useWhen: [input.useWhen],
    avoidWhen: [input.avoidWhen],
    copyRoot: `enterprise/${input.name}`,
    example: `examples/enterprise/${input.name}.tsx`,
  };
}

type SnapshotResult =
  | { readonly valid: true; readonly value: unknown }
  | { readonly valid: false };

function cloneJsonValue(value: unknown, ancestors: Set<object>): SnapshotResult {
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
    for (const item of value) {
      const snapshot = cloneJsonValue(item, ancestors);
      if (!snapshot.valid) {
        ancestors.delete(value);
        return snapshot;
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
  const result: Record<string, unknown> = Object.create(null) as Record<
    string,
    unknown
  >;
  for (const [key, item] of Object.entries(value)) {
    const snapshot = cloneJsonValue(item, ancestors);
    if (!snapshot.valid) {
      ancestors.delete(value);
      return snapshot;
    }
    Object.defineProperty(result, key, {
      configurable: false,
      enumerable: true,
      value: snapshot.value,
      writable: false,
    });
  }
  ancestors.delete(value);
  return { valid: true, value: Object.freeze(result) };
}

function isArtifact(value: unknown): value is AISuppliedArtifact {
  if (typeof value !== "object" || value === null || Array.isArray(value)) {
    return false;
  }
  const artifact = value as Readonly<Record<string, unknown>>;
  const provenance = artifact.provenance;
  return (
    typeof artifact.id === "string" &&
    artifact.id.length > 0 &&
    (artifact.status === "draft" ||
      artifact.status === "ready" ||
      artifact.status === "accepted" ||
      artifact.status === "rejected") &&
    typeof artifact.confidence === "number" &&
    Number.isFinite(artifact.confidence) &&
    artifact.confidence >= 0 &&
    artifact.confidence <= 1 &&
    typeof artifact.revision === "string" &&
    artifact.revision.length > 0 &&
    typeof provenance === "object" &&
    provenance !== null &&
    !Array.isArray(provenance) &&
    Array.isArray(
      (provenance as Readonly<Record<string, unknown>>).sourceIds,
    ) &&
    (
      (provenance as Readonly<Record<string, unknown>>)
        .sourceIds as readonly unknown[]
    ).every((sourceId) => typeof sourceId === "string" && sourceId.length > 0)
  );
}

export function prepareAIArtifacts<T>(
  state: BusinessDataState,
  values: readonly T[],
  isComplete: (value: T & AISuppliedArtifact) => boolean = () => true,
): readonly (T & AISuppliedArtifact)[] {
  if (state.status !== "ready") return [];
  const result: (T & AISuppliedArtifact)[] = [];
  for (const value of values) {
    const snapshot = cloneJsonValue(value, new Set());
    if (snapshot.valid && isArtifact(snapshot.value)) {
      const artifact = snapshot.value as T & AISuppliedArtifact;
      if (isComplete(artifact)) {
        result.push(artifact);
      }
    }
  }
  return Object.freeze(result);
}

function isCompleteAIActionFact(value: unknown): boolean {
  if (value === null || typeof value === "boolean") return true;
  if (typeof value === "string") return value.trim().length > 0;
  if (typeof value === "number") return Number.isFinite(value);
  if (Array.isArray(value)) {
    return value.length > 0 && value.every(isCompleteAIActionFact);
  }
  if (typeof value !== "object") return false;
  const prototype = Object.getPrototypeOf(value);
  if (prototype !== Object.prototype && prototype !== null) return false;
  const entries = Object.entries(value);
  return (
    entries.length > 0 &&
    entries.every(([, nestedValue]) => isCompleteAIActionFact(nestedValue))
  );
}

export function hasCompleteAIActionFacts(...values: readonly unknown[]): boolean {
  return values.length > 0 && values.every(isCompleteAIActionFact);
}

export function hasCompleteAIActionRecord(
  value: unknown,
  requiredKeys: readonly string[],
): value is Readonly<Record<string, unknown>> {
  if (typeof value !== "object" || value === null || Array.isArray(value)) {
    return false;
  }
  const prototype = Object.getPrototypeOf(value);
  if (prototype !== Object.prototype && prototype !== null) return false;
  const record = value as Readonly<Record<string, unknown>>;
  return requiredKeys.every(
    (key) =>
      Object.hasOwn(record, key) && hasCompleteAIActionFacts(record[key]),
  );
}

export function hasCompleteAIActionList(
  value: unknown,
  isComplete: (item: unknown) => boolean,
): value is readonly unknown[] {
  return Array.isArray(value) && value.length > 0 && value.every(isComplete);
}

export function resolveAIAppearanceClassName(
  appearance: AIEnhancementAppearance | undefined,
): string {
  const variant =
    appearance?.variant === "compact"
      ? "grid gap-2 sm:grid-cols-2"
      : "grid gap-5 lg:grid-cols-[minmax(0,2fr)_minmax(14rem,1fr)]";
  const density =
    appearance?.density === "compact"
      ? "p-3 text-sm"
      : appearance?.density === "spacious"
        ? "p-8"
        : "p-4";
  const surface =
    appearance?.surface === "elevated"
      ? "border bg-card shadow-sm"
      : appearance?.surface === "outlined"
        ? "border bg-background"
        : "bg-transparent";
  const radius =
    appearance?.radius === "none"
      ? "rounded-none"
      : appearance?.radius === "large"
        ? "rounded-xl"
        : appearance?.radius === "small"
          ? "rounded-sm"
          : "rounded-md";
  const image =
    appearance?.imageTreatment === "contain"
      ? "object-contain bg-contain"
      : appearance?.imageTreatment === "cover"
        ? "object-cover bg-cover"
        : appearance?.imageTreatment === "background"
          ? "bg-center bg-no-repeat"
          : "";
  const mobile =
    appearance?.mobilePresentation === "drill-in"
      ? "max-sm:flex max-sm:overflow-x-auto"
      : appearance?.mobilePresentation === "cards"
        ? "max-sm:grid max-sm:grid-cols-1"
        : "max-sm:flex max-sm:flex-col";
  return [
    variant,
    density,
    surface,
    radius,
    image,
    mobile,
    appearance?.classNames?.root,
  ]
    .filter(Boolean)
    .join(" ");
}

export function aiSlotClassName(
  appearance: AIEnhancementAppearance | undefined,
  slot: Exclude<AIEnhancementSlot, "root">,
  baseClassName: string,
): string {
  return [baseClassName, appearance?.classNames?.[slot]]
    .filter(Boolean)
    .join(" ");
}

export function aiSlotsClassName(
  appearance: AIEnhancementAppearance | undefined,
  slots: readonly Exclude<AIEnhancementSlot, "root">[],
  baseClassName: string,
): string {
  return [
    baseClassName,
    ...slots.map((slot) => appearance?.classNames?.[slot]),
  ]
    .filter(Boolean)
    .join(" ");
}
