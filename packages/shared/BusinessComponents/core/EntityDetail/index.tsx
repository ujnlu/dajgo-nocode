import type {
  BusinessAppearance,
  BusinessComponentProps,
  BusinessRecord,
} from "../../contracts";
import {
  BusinessDetail,
  BusinessField,
  BusinessRecordActions,
} from "../../shared";
import {
  type CoreFieldDefinition,
  coreDataStates,
  coreRecipes,
  coreRecords,
  defineCoreDescriptor,
  formatCoreValue,
  projectRecordFields,
  resolveCoreAppearanceClassName,
} from "../shared";
import { RecordVisual } from "../shared/RecordVisual";

export type EntityDetailSlot =
  | "root"
  | "header"
  | "fields"
  | "field"
  | "actions"
  | "footer";
export type EntityDetailAppearance = BusinessAppearance<
  "record" | "compact" | "page",
  EntityDetailSlot
>;
export interface EntityDetailProps
  extends BusinessComponentProps<
    BusinessRecord,
    { readonly title: string; readonly status?: string; readonly image?: string }
  > {
  readonly fieldDefinitions: readonly CoreFieldDefinition[];
  readonly optionLabels?: Readonly<Record<string, Readonly<Record<string, string>>>>;
  readonly appearance?: EntityDetailAppearance;
}

export function EntityDetail({
  records: suppliedRecords,
  fields,
  actions,
  permissions,
  state,
  labels,
  fieldDefinitions,
  optionLabels,
  appearance,
}: EntityDetailProps) {
  const records = coreRecords(suppliedRecords);
  const record = records[0];
  const projections = record
    ? projectRecordFields(record, fieldDefinitions, optionLabels)
    : [];
  const variant = appearance?.variant ?? "record";
  const fieldsClassName =
    variant === "compact"
      ? coreRecipes.compactStack
      : variant === "page"
        ? coreRecipes.fields
        : coreRecipes.stack;

  return (
    <BusinessDetail
      state={state}
      title={
        state.status === "ready" && record
          ? formatCoreValue(record.values[fields.title])
          : (labels.title ?? "Record detail")
      }
      description={labels.description}
      appearance={{
        variant: variant === "page" ? "page" : "inline",
        classNames: { root: resolveCoreAppearanceClassName(appearance) },
      }}
      toolbar={
        state.status === "ready" && record ? (
          <BusinessRecordActions
            state={state}
            record={record}
            permissions={permissions}
            actions={actions}
            updatePayload={{ recordId: record.id, values: {} }}
            labels={labels}
          />
        ) : null
      }
    >
      {fields.image && record ? (
        <RecordVisual
          image={String(record.values[fields.image] ?? "")}
          recordId={record.id}
          alt={formatCoreValue(record.values[fields.title])}
          className="mb-4 aspect-video w-full rounded-lg object-cover"
        />
      ) : null}
      <div
        data-view="EntityDetail"
        data-layout={variant}
        className={appearance?.classNames?.fields ?? fieldsClassName}
      >
        {projections.map((field) => (
          <BusinessField
            key={field.key}
            state={{ status: "ready" }}
            label={field.label}
            value={field.value}
            appearance={{ classNames: { root: appearance?.classNames?.field ?? "" } }}
          />
        ))}
      </div>
    </BusinessDetail>
  );
}

export const entityDetailDescriptor = defineCoreDescriptor({
  name: "EntityDetail",
  category: "core",
  description: "Schema-driven record detail with field projection and record actions.",
  capabilities: ["record-detail", "field-projection", "record-actions"],
  industryTags: ["cross-industry"],
  useWhen: ["Users inspect one entity record and its declared fields."],
  avoidWhen: ["The page needs editorial profile composition or several child views."],
  variants: ["record", "compact", "page"],
  baseComponents: ["Card", "Field", "Button"],
  sharedComponents: ["BusinessDetail", "BusinessField", "BusinessRecordActions"],
  actions: ["update", "delete"],
  states: coreDataStates,
  responsive: ["field grid collapses to one column"],
  copyRoot: "core/EntityDetail",
  example: "examples/core/EntityDetail.tsx",
});
