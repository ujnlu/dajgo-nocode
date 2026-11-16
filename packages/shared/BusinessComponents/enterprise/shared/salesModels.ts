import type {
  BusinessActions,
  BusinessAppearance,
  BusinessDataState,
  BusinessLabels,
  BusinessPermissions,
  BusinessRecord,
  BusinessValue,
} from "../../contracts";

export type EnterpriseSalesSlot =
  | "root"
  | "content"
  | "item"
  | "heading"
  | "status"
  | "metadata"
  | "actions";

export interface EnterpriseSalesBaseProps<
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
  readonly appearance?: BusinessAppearance<TVariant, EnterpriseSalesSlot>;
}

export interface EnterpriseSalesDescriptor<
  TName extends string = string,
  TAction extends string = string,
> {
  readonly name: TName;
  readonly category: "enterprise";
  readonly domain: "sales-customer";
  readonly description: string;
  readonly capabilities: readonly string[];
  readonly actions: readonly TAction[];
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

interface SalesDescriptorInput<
  TName extends string,
  TActions extends readonly string[],
> {
  readonly name: TName;
  readonly description: string;
  readonly capabilities: readonly string[];
  readonly actions: TActions;
  readonly requiredInputs: readonly string[];
  readonly variants: readonly string[];
  readonly baseComponents: readonly string[];
  readonly useWhen: string;
  readonly avoidWhen: string;
}

export function defineEnterpriseSalesDescriptor<
  const TName extends string,
  const TActions extends readonly string[],
>(
  input: SalesDescriptorInput<TName, TActions>,
): EnterpriseSalesDescriptor<TName, TActions[number]> {
  return {
    ...input,
    category: "enterprise",
    domain: "sales-customer",
    states: ["ready", "loading", "empty", "error", "permission"],
    useWhen: [input.useWhen],
    avoidWhen: [input.avoidWhen],
    copyRoot: `enterprise/${input.name}`,
    example: `examples/enterprise/${input.name}.tsx`,
  };
}

export interface SalesStage {
  readonly id: string;
  readonly label: string;
}

export interface StagedSalesRecord {
  readonly id: string;
  readonly title: string;
  readonly stageId: string;
  readonly value?: BusinessValue;
}

export interface AllowedSalesTransition {
  readonly id: string;
  readonly recordId: string;
  readonly fromStageId: string;
  readonly targetStageId: string;
  readonly label: string;
}

export function groupRecordsByDeclaredStage(
  stages: readonly SalesStage[],
  records: readonly StagedSalesRecord[],
) {
  const stageSnapshot = Object.freeze(
    stages.map((stage) => Object.freeze({ ...stage })),
  );
  const recordSnapshot = Object.freeze(
    records.flatMap((record) => {
      const value =
        record.value === undefined
          ? undefined
          : snapshotSalesValue(record.value);
      return record.value !== undefined && value === undefined
        ? []
        : [
            Object.freeze({
              ...record,
              ...(value === undefined ? {} : { value }),
            }),
          ];
    }),
  );
  const stageIds = new Set(stageSnapshot.map(({ id }) => id));
  return Object.freeze({
    groups: Object.freeze(
      stageSnapshot.map((stage) =>
        Object.freeze({
          ...stage,
          records: Object.freeze(
            recordSnapshot.filter(({ stageId }) => stageId === stage.id),
          ),
        }),
      ),
    ),
    unmatched: Object.freeze(
      recordSnapshot.filter(({ stageId }) => !stageIds.has(stageId)),
    ),
  });
}

export interface SalesQuoteLine {
  readonly id: string;
  readonly label: string;
  readonly quantity: number;
  readonly unitPrice: number;
  readonly amount?: number;
}

export function isValidQuoteLine(line: SalesQuoteLine): boolean {
  return (
    Number.isFinite(line.quantity) &&
    line.quantity >= 0 &&
    Number.isFinite(line.unitPrice) &&
    line.unitPrice >= 0
  );
}

export interface LeadFieldMapping {
  readonly sourceField: string;
  readonly targetField: string;
  readonly value: BusinessValue;
}

export function isValidLeadMappings(
  mappings: readonly LeadFieldMapping[],
): boolean {
  return snapshotLeadMappings(mappings) !== undefined;
}

export function snapshotLeadMappings(
  mappings: readonly LeadFieldMapping[],
): readonly LeadFieldMapping[] | undefined {
  if (
    !(
    mappings.length > 0 &&
    mappings.every(
      ({ sourceField, targetField }) =>
        sourceField.trim().length > 0 && targetField.trim().length > 0,
    ))
  ) {
    return undefined;
  }
  const snapshot: LeadFieldMapping[] = [];
  for (const mapping of mappings) {
    const value = snapshotSalesValue(mapping.value);
    if (value === undefined) {
      return undefined;
    }
    snapshot.push(
      Object.freeze({
        sourceField: mapping.sourceField,
        targetField: mapping.targetField,
        value,
      }),
    );
  }
  return Object.freeze(snapshot);
}

export function formatFiniteSalesNumber(value: number): string {
  return Number.isFinite(value) ? String(value) : "—";
}

export function hasValidSalesFacts(...facts: readonly string[]): boolean {
  return facts.every((fact) => fact.trim().length > 0);
}

export interface ActivityDraft {
  readonly subject: string;
  readonly body: string;
}

export function isValidActivityDraft(draft: ActivityDraft): boolean {
  return draft.subject.trim().length > 0 && draft.body.trim().length > 0;
}

export interface CommissionInputs {
  readonly baseAmount: number;
  readonly rate: number;
  readonly adjustments?: number;
}

export function buildCommissionCalculationIntent(
  commissionId: string,
  expectedStatus: string,
  inputs: CommissionInputs,
) {
  if (
    !hasValidSalesFacts(commissionId, expectedStatus) ||
    !Number.isFinite(inputs.baseAmount) ||
    inputs.baseAmount < 0 ||
    !Number.isFinite(inputs.rate) ||
    inputs.rate < 0 ||
    (inputs.adjustments !== undefined &&
      !Number.isFinite(inputs.adjustments))
  ) {
    return undefined;
  }
  return {
    commissionId,
    expectedStatus,
    inputs: {
      baseAmount: inputs.baseAmount,
      rate: inputs.rate,
      ...(inputs.adjustments === undefined
        ? {}
        : { adjustments: inputs.adjustments }),
    },
  };
}

function cloneSalesValue(
  value: BusinessValue,
  ancestors: WeakSet<object>,
): BusinessValue {
  if (typeof value === "number") {
    if (!Number.isFinite(value)) {
      throw new Error("Non-finite business value");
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
    throw new Error("Cyclic business value");
  }
  ancestors.add(value);
  try {
    if (Array.isArray(value)) {
      return Object.freeze(
        value.map((item) => cloneSalesValue(item, ancestors)),
      );
    }
    const prototype = Object.getPrototypeOf(value);
    if (prototype !== Object.prototype && prototype !== null) {
      throw new Error("Non-plain business value");
    }
    const result = Object.create(null) as Record<string, BusinessValue>;
    for (const [key, item] of Object.entries(value)) {
      Object.defineProperty(result, key, {
        configurable: false,
        enumerable: true,
        value: cloneSalesValue(item, ancestors),
        writable: false,
      });
    }
    return Object.freeze(result);
  } finally {
    ancestors.delete(value);
  }
}

export function snapshotSalesValue(
  value: BusinessValue,
): BusinessValue | undefined {
  try {
    return cloneSalesValue(value, new WeakSet());
  } catch {
    return undefined;
  }
}

export function formatSalesValue(value: BusinessValue): string {
  const snapshot = snapshotSalesValue(value);
  if (snapshot === undefined || snapshot === null) {
    return "—";
  }
  if (typeof snapshot === "object") {
    return JSON.stringify(snapshot);
  }
  return String(snapshot);
}

export function resolveSalesAppearanceClassName(
  appearance:
    | BusinessAppearance<string, EnterpriseSalesSlot>
    | undefined,
  baseClassName = "flex flex-col gap-4",
): string {
  const density =
    appearance?.density === "compact"
      ? "business-density-compact gap-3"
      : appearance?.density === "spacious"
        ? "business-density-spacious gap-6"
        : "business-density-comfortable gap-4";
  const surface =
    appearance?.surface === "outlined"
      ? "border"
      : appearance?.surface === "elevated"
        ? "bg-card"
        : "";
  const radius =
    appearance?.radius === "small"
      ? "rounded-sm"
      : appearance?.radius === "large"
        ? "rounded-lg"
        : appearance?.radius === "none"
          ? "rounded-none"
          : "rounded-md";
  const elevation =
    appearance?.elevation === "subtle"
      ? "shadow-sm"
      : appearance?.elevation === "overlay"
        ? "shadow-lg"
        : "";
  const mobile =
    appearance?.mobilePresentation === "cards"
      ? "max-sm:grid max-sm:grid-cols-1"
      : appearance?.mobilePresentation === "drill-in"
        ? "max-sm:block"
        : "max-sm:flex-col";
  const emphasis =
    appearance?.emphasis === "status"
      ? "border-s-4 border-s-primary"
      : appearance?.emphasis === "action"
        ? "ring-1 ring-primary/30"
        : appearance?.emphasis === "media"
          ? "overflow-hidden"
          : "text-foreground";
  const image =
    appearance?.imageTreatment === "none"
      ? "[&_img]:hidden"
      : appearance?.imageTreatment === "contain"
        ? "[&_img]:h-full [&_img]:w-full [&_img]:object-contain"
        : appearance?.imageTreatment === "background"
          ? "relative [&_img]:absolute [&_img]:inset-0 [&_img]:-z-10"
          : appearance?.imageTreatment === "cover"
            ? "[&_img]:h-full [&_img]:w-full [&_img]:object-cover"
            : "";
  const detail =
    appearance?.detailPresentation === "sheet"
      ? "[&_[data-detail]]:fixed [&_[data-detail]]:inset-y-0 [&_[data-detail]]:end-0"
      : appearance?.detailPresentation === "dialog"
        ? "[&_[data-detail]]:fixed [&_[data-detail]]:inset-1/2"
        : appearance?.detailPresentation === "page"
          ? "[&_[data-detail]]:min-h-screen"
          : appearance?.detailPresentation === "inline"
            ? "[&_[data-detail]]:static"
            : "";
  return [
    baseClassName,
    density,
    surface,
    radius,
    elevation,
    mobile,
    emphasis,
    image,
    detail,
    appearance?.classNames?.root,
  ]
    .filter(Boolean)
    .join(" ");
}

export function resolveSalesSlotClassName(
  appearance:
    | BusinessAppearance<string, EnterpriseSalesSlot>
    | undefined,
  slot: EnterpriseSalesSlot,
  baseClassName?: string,
): string {
  return [baseClassName, appearance?.classNames?.[slot]]
    .filter(Boolean)
    .join(" ");
}
