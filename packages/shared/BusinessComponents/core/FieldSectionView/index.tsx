import { Badge } from "@/components/ui/badge";
import type {
  BusinessAppearance,
  BusinessComponentProps,
  BusinessRecord,
} from "../../contracts";
import { BusinessField, BusinessSurface } from "../../shared";
import {
  type CoreFieldDefinition,
  coreDataStates,
  coreRecipes,
  defineCoreDescriptor,
  projectRecordFields,
  resolveCoreAppearanceClassName,
} from "../shared";

export interface FieldSectionDefinition extends CoreFieldDefinition {
  readonly required?: boolean;
  readonly readOnly?: boolean;
}
export type FieldSectionViewSlot =
  | "root"
  | "fields"
  | "field"
  | "meta"
  | "description";
export type FieldSectionViewAppearance = BusinessAppearance<
  "stacked" | "two-column" | "inline",
  FieldSectionViewSlot
>;
export interface FieldSectionViewProps
  extends BusinessComponentProps<
    BusinessRecord,
    { readonly title: string }
  > {
  readonly sectionFields: readonly FieldSectionDefinition[];
  readonly appearance?: FieldSectionViewAppearance;
}

export function FieldSectionView({
  records,
  state,
  labels,
  sectionFields,
  appearance,
}: FieldSectionViewProps) {
  const record = records[0];
  const projections = record
    ? projectRecordFields(record, sectionFields)
    : [];
  const variant = appearance?.variant ?? "stacked";
  const fieldsClassName =
    variant === "two-column"
      ? coreRecipes.fields
      : variant === "inline"
        ? coreRecipes.compactStack
        : coreRecipes.stack;

  return (
    <BusinessSurface
      state={state}
      title={labels.title ?? "Fields"}
      description={labels.description}
      appearance={{
        variant: "inset",
        classNames: { root: resolveCoreAppearanceClassName(appearance) },
      }}
    >
      <div
        data-view="FieldSectionView"
        data-variant={variant}
        data-layout={variant}
        className={appearance?.classNames?.fields ?? fieldsClassName}
      >
        {projections.map((field, index) => {
          const definition = sectionFields[index];
          return (
            <BusinessField
              key={field.key}
              state={{ status: "ready" }}
              label={
                <span className={coreRecipes.actions}>
                  {field.label}
                  {definition?.required ? (
                    <Badge variant="outline">{labels.required ?? "Required"}</Badge>
                  ) : null}
                  {definition?.readOnly ? (
                    <Badge variant="secondary">{labels.readOnly ?? "Read only"}</Badge>
                  ) : null}
                </span>
              }
              value={field.value}
              description={definition?.description}
              appearance={{
                variant:
                  appearance?.variant === "inline" ? "inline" : "stacked",
                classNames: { root: appearance?.classNames?.field ?? "" },
              }}
            />
          );
        })}
      </div>
    </BusinessSurface>
  );
}

export const fieldSectionViewDescriptor = defineCoreDescriptor({
  name: "FieldSectionView",
  category: "core",
  description: "Grouped dynamic fields with required and read-only delivery metadata.",
  capabilities: ["field-group", "field-delivery", "field-metadata"],
  industryTags: ["cross-industry"],
  useWhen: ["A record page needs a named group of conditionally delivered fields."],
  avoidWhen: ["Users need full record navigation or bulk editing."],
  variants: ["stacked", "two-column", "inline"],
  baseComponents: ["Field", "Badge", "Card"],
  sharedComponents: ["BusinessField", "BusinessSurface"],
  actions: [],
  states: coreDataStates,
  responsive: ["two columns collapse to one"],
  copyRoot: "core/FieldSectionView",
  example: "examples/core/FieldSectionView.tsx",
});
