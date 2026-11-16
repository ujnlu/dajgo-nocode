import type { ReactNode } from "react";
import type {
  BusinessAppearance,
  BusinessComponentProps,
  BusinessRecord,
} from "../../contracts";
import { BusinessDetail, BusinessField } from "../../shared";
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

export type DetailViewSlot =
  | "root"
  | "summary"
  | "content"
  | "fields"
  | "aside"
  | "footer";
export type DetailViewAppearance = BusinessAppearance<
  "profile" | "card" | "split",
  DetailViewSlot
>;
export interface DetailViewProps
  extends BusinessComponentProps<
    BusinessRecord,
    { readonly title: string; readonly status?: string }
  > {
  readonly summaryFields: readonly CoreFieldDefinition[];
  readonly optionLabels?: Readonly<Record<string, Readonly<Record<string, string>>>>;
  readonly aside?: ReactNode;
  readonly footer?: ReactNode;
  readonly appearance?: DetailViewAppearance;
}

export function DetailView({
  records: suppliedRecords,
  fields,
  state,
  labels,
  summaryFields,
  optionLabels,
  aside,
  footer,
  appearance,
}: DetailViewProps) {
  const records = coreRecords(suppliedRecords);
  const record = records[0];
  const projections = record
    ? projectRecordFields(record, summaryFields, optionLabels)
    : [];
  const variant = appearance?.variant ?? "profile";
  const contentClassName =
    variant === "split"
      ? coreRecipes.split
      : variant === "card"
        ? coreRecipes.fields
        : coreRecipes.stack;

  return (
    <BusinessDetail
      state={state}
      title={
        state.status === "ready" && record
          ? formatCoreValue(record.values[fields.title])
          : (labels.title ?? "Detail")
      }
      description={labels.description}
      footer={footer}
      appearance={{
        variant: "page",
        classNames: { root: resolveCoreAppearanceClassName(appearance) },
      }}
    >
      <div
        data-view="DetailView"
        data-variant={variant}
        data-layout={variant}
        className={appearance?.classNames?.content ?? contentClassName}
      >
        <section
          aria-label={labels.summary ?? "Summary"}
          className={appearance?.classNames?.summary}
        >
          <div className={appearance?.classNames?.fields ?? coreRecipes.fields}>
            {projections.map((field) => (
              <BusinessField
                key={field.key}
                state={{ status: "ready" }}
                label={field.label}
                value={field.value}
              />
            ))}
          </div>
        </section>
        {aside ? (
          <aside className={appearance?.classNames?.aside}>{aside}</aside>
        ) : null}
      </div>
    </BusinessDetail>
  );
}

export const detailViewDescriptor = defineCoreDescriptor({
  name: "DetailView",
  category: "core",
  description: "Editorial profile or split detail composition for a single record.",
  capabilities: ["profile-detail", "summary-composition", "supporting-content"],
  industryTags: ["cross-industry"],
  useWhen: ["A detail page needs a strong summary plus supporting content."],
  avoidWhen: ["A compact schema-only record inspector is sufficient."],
  variants: ["profile", "card", "split"],
  baseComponents: ["Card", "Field"],
  sharedComponents: ["BusinessDetail", "BusinessField"],
  actions: [],
  states: coreDataStates,
  responsive: ["split detail collapses to stacked content"],
  copyRoot: "core/DetailView",
  example: "examples/core/DetailView.tsx",
});
